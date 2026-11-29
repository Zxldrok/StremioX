import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { readJsonFile } from "@stremiox/core";
import {
  isSafeExtensionId,
  parseExtensionManifest,
} from "@stremiox/extensions";
import {
  isSafeThemeId,
  parseThemeManifest,
} from "@stremiox/themes";
import { canonicalBytes } from "./canonical.js";
import { MarketplaceValidationError } from "./errors.js";
import { normalizeKeyId } from "./keys.js";
import { getPackageDirectory, getRemoteSnapshotsPath } from "./paths.js";
import {
  assertNoSymlinks,
  assertRealDirectory,
  assertSafeRelativePath,
  assertSafeSourceUrl,
  normalizeIntegrityHash,
} from "./security.js";
import {
  MARKETPLACE_SCHEMA_VERSION,
  REMOTE_CATALOG_KIND,
  REMOTE_CATALOG_SCHEMA_VERSION,
  REMOTE_SIGNATURE_ALGORITHM,
  type CatalogSnapshotsFile,
  type CatalogSource,
  type LocalCatalog,
  type MarketplaceEntry,
  type MarketplaceFetchOptions,
  type MarketplaceFetchResponse,
  type RemoteCatalogEnvelope,
  type RemoteCatalogSignature,
  type RemoteCatalogSnapshot,
  type RemoteCatalogVerification,
  type RemoteSignatureStatus,
} from "./types.js";
import { parseCatalogProvenance, parseLocalCatalog } from "./validation.js";

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SIGNATURE_PATTERN = /^[a-f0-9]{128}$/;

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBoundedText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== "string") {
    throw new MarketplaceValidationError(`${label} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new MarketplaceValidationError(`${label} must be a non-empty string of at most ${maxLength} characters`);
  }
  return trimmed;
}

function parseSignature(value: unknown, index: number): RemoteCatalogSignature {
  if (!isRecord(value)) {
    throw new MarketplaceValidationError(`signatures[${index}] must be an object`);
  }
  const keyId = normalizeKeyId(value.keyId, `signatures[${index}].keyId`);
  if (value.algorithm !== REMOTE_SIGNATURE_ALGORITHM) {
    throw new MarketplaceValidationError(`signatures[${index}].algorithm must be ed25519`);
  }
  const rawValue = readBoundedText(value.value, `signatures[${index}].value`, 128).toLowerCase();
  if (!SIGNATURE_PATTERN.test(rawValue)) {
    throw new MarketplaceValidationError(`signatures[${index}].value must be a 64-byte hex signature`);
  }
  return { keyId, algorithm: REMOTE_SIGNATURE_ALGORITHM, value: rawValue };
}

function parseEnvelope(value: unknown): { envelope: RemoteCatalogEnvelope; digest: string } {
  if (!isRecord(value)) {
    throw new MarketplaceValidationError("remote catalog must be a JSON object");
  }
  if (value.kind !== REMOTE_CATALOG_KIND) {
    throw new MarketplaceValidationError(`remote catalog kind must be '${REMOTE_CATALOG_KIND}'`);
  }
  if (value.schemaVersion !== REMOTE_CATALOG_SCHEMA_VERSION) {
    throw new MarketplaceValidationError("unsupported remote catalog schema version");
  }
  if (!Array.isArray(value.signatures) || value.signatures.length === 0 || value.signatures.length > 8) {
    throw new MarketplaceValidationError("remote catalog must have 1 to 8 signatures");
  }
  const signatures = value.signatures.map((item, index) => parseSignature(item, index));
  const keyIds = signatures.map((signature) => signature.keyId);
  if (new Set(keyIds).size !== keyIds.length) {
    throw new MarketplaceValidationError("remote catalog contains duplicate signing key ids");
  }
  return {
    envelope: {
      kind: REMOTE_CATALOG_KIND,
      schemaVersion: REMOTE_CATALOG_SCHEMA_VERSION,
      catalog: value.catalog as LocalCatalog,
      signatures,
    },
    digest: sha256Hex(canonicalBytes(value)),
  };
}

/**
 * Verifies a remote catalog against keys pinned by the caller. Trust and
 * provenance always come from the local source configuration, never from the
 * document being verified.
 */
export function verifyRemoteCatalog(
  value: unknown,
  source: CatalogSource,
  options: { fetchedAt?: string } = {},
): RemoteCatalogVerification {
  const { envelope, digest } = parseEnvelope(value);
  const catalog = parseLocalCatalog(envelope.catalog);
  const payload = canonicalBytes({
    kind: envelope.kind,
    schemaVersion: envelope.schemaVersion,
    catalog: envelope.catalog,
  });

  const signatures: RemoteSignatureStatus[] = [];
  const validKeyIds: string[] = [];
  for (const signature of envelope.signatures) {
    const pinned = source.publicKeys[signature.keyId];
    if (pinned === undefined) {
      signatures.push({
        keyId: signature.keyId,
        valid: false,
        reason: "key id is not pinned by this source",
      });
      continue;
    }
    try {
      const key = createPublicKey(pinned);
      if (key.asymmetricKeyType !== "ed25519") {
        throw new Error("pinned key is not Ed25519");
      }
      if (!verify(null, payload, key, Buffer.from(signature.value, "hex"))) {
        throw new Error("signature does not match the canonical catalog payload");
      }
      validKeyIds.push(signature.keyId);
      signatures.push({ keyId: signature.keyId, valid: true, reason: null });
    } catch (error) {
      signatures.push({
        keyId: signature.keyId,
        valid: false,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (validKeyIds.length < source.minSignatures) {
    throw new MarketplaceValidationError(
      `catalog has ${validKeyIds.length} valid signature(s); source requires ${source.minSignatures}`,
    );
  }

  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(fetchedAt))) {
    throw new MarketplaceValidationError("fetchedAt must be an ISO date");
  }
  const provenance = {
    source: source.name,
    url: source.url,
    trust: source.trust,
    keyIds: validKeyIds.sort(),
    signatureCount: validKeyIds.length,
    priority: source.priority,
    catalogDigest: digest,
    catalogUpdatedAt: catalog.updatedAt,
    fetchedAt,
  };

  return {
    catalog: {
      ...catalog,
      entries: catalog.entries.map((entry) => ({
        ...entry,
        trust: source.trust,
        provenance,
      })),
    },
    envelopeDigest: digest,
    provenance,
    signatures,
  };
}

export function parseCatalogSnapshots(value: unknown): CatalogSnapshotsFile {
  if (!isRecord(value)) {
    throw new MarketplaceValidationError("snapshots file must be a JSON object");
  }
  if (value.version !== MARKETPLACE_SCHEMA_VERSION) {
    throw new MarketplaceValidationError("unsupported snapshots version");
  }
  if (!Array.isArray(value.snapshots)) {
    throw new MarketplaceValidationError("snapshots must be an array");
  }
  const names = new Set<string>();
  const snapshots: RemoteCatalogSnapshot[] = value.snapshots.map((item, index): RemoteCatalogSnapshot => {
    if (!isRecord(item)) {
      throw new MarketplaceValidationError(`snapshots[${index}] must be an object`);
    }
    const label = `snapshots[${index}]`;
    const source = readBoundedText(item.source, `${label}.source`, 64).toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(source)) {
      throw new MarketplaceValidationError(`${label}.source is not a safe slug`);
    }
    if (names.has(source)) {
      throw new MarketplaceValidationError(`duplicate snapshot source: ${source}`);
    }
    names.add(source);
    const fetchedAt = readBoundedText(item.fetchedAt, `${label}.fetchedAt`, 40);
    if (Number.isNaN(Date.parse(fetchedAt))) {
      throw new MarketplaceValidationError(`${label}.fetchedAt must be an ISO date`);
    }
    return {
      version: MARKETPLACE_SCHEMA_VERSION,
      source,
      url: assertSafeSourceUrl(readBoundedText(item.url, `${label}.url`, 500), `${label}.url`),
      envelopeDigest: normalizeIntegrityHash(item.envelopeDigest, `${label}.envelopeDigest`),
      fetchedAt,
      provenance: parseCatalogProvenance(item.provenance, `${label}.provenance`),
      catalog: parseLocalCatalog(item.catalog),
    };
  });
  return { version: MARKETPLACE_SCHEMA_VERSION, snapshots };
}

export async function loadSnapshots(
  env: NodeJS.ProcessEnv = process.env,
): Promise<CatalogSnapshotsFile> {
  try {
    return parseCatalogSnapshots(await readJsonFile<unknown>(getRemoteSnapshotsPath(env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { version: MARKETPLACE_SCHEMA_VERSION, snapshots: [] };
    }
    throw error;
  }
}

/** Default HTTPS fetcher with manual, revalidated redirects and byte limits. */
export async function defaultMarketplaceFetcher(
  url: string,
  options: MarketplaceFetchOptions = {},
): Promise<MarketplaceFetchResponse> {
  let current = assertSafeSourceUrl(url);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const signal = AbortSignal.timeout(timeoutMs);

  for (let hop = 0; hop <= 3; hop += 1) {
    const response = await fetch(current, { redirect: "manual", signal });
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (location === null) throw new MarketplaceValidationError("redirect without a Location header");
      current = assertSafeSourceUrl(new URL(location, current).toString());
      await response.arrayBuffer().catch(() => undefined);
      continue;
    }
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.byteLength > maxBytes) {
      throw new MarketplaceValidationError(`response exceeds the ${maxBytes} byte limit`);
    }
    return {
      status: response.status,
      body,
      contentType: response.headers.get("content-type"),
    };
  }
  throw new MarketplaceValidationError("too many redirects while fetching a remote catalog");
}

async function fetchBytes(
  url: string,
  options: MarketplaceFetchOptions,
): Promise<Uint8Array> {
  const safeUrl = assertSafeSourceUrl(url);
  const response = await (options.fetcher ?? defaultMarketplaceFetcher)(safeUrl);
  if (response.status < 200 || response.status >= 300) {
    throw new MarketplaceValidationError(`HTTP ${response.status} while fetching ${safeUrl}`);
  }
  if (!(response.body instanceof Uint8Array)) {
    throw new MarketplaceValidationError("fetcher returned an invalid body");
  }
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  if (response.body.byteLength > maxBytes) {
    throw new MarketplaceValidationError(`response exceeds the ${maxBytes} byte limit`);
  }
  return response.body;
}

async function parseFetchedJson(url: string, options: MarketplaceFetchOptions): Promise<unknown> {
  const bytes = await fetchBytes(url, options);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new MarketplaceValidationError(`remote catalog at ${url} is not valid JSON`);
  }
}

/** Downloads and verifies one signed catalog. Network errors are surfaced to the caller. */
export async function fetchRemoteCatalog(
  source: CatalogSource,
  options: MarketplaceFetchOptions = {},
): Promise<RemoteCatalogVerification> {
  const document = await parseFetchedJson(source.url, options);
  return verifyRemoteCatalog(document, source);
}

function parseLocalManifest(
  bytes: Uint8Array,
  kind: MarketplaceEntry["kind"],
): { id: string; version: string; stremioShellRange: string; stremioUiBuild: string | null; requires: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new MarketplaceValidationError("remote manifest.json is not valid JSON");
  }
  const manifest = kind === "theme"
    ? parseThemeManifest(raw)
    : parseExtensionManifest(raw);
  return {
    id: manifest.id,
    version: manifest.version,
    stremioShellRange: manifest.stremioShellRange,
    stremioUiBuild: manifest.stremioUiBuild,
    requires: manifest.requires,
  };
}

export interface MaterializeResult {
  root: string;
  downloaded: boolean;
  verified: boolean;
}

function isSameManifest(entry: MarketplaceEntry, manifest: ReturnType<typeof parseLocalManifest>): boolean {
  return manifest.id === entry.id &&
    manifest.version === entry.version &&
    manifest.stremioShellRange === entry.compatibility.stremioShellRange &&
    manifest.stremioUiBuild === entry.compatibility.stremioUiBuild;
}

async function directoryIsValid(entry: MarketplaceEntry, root: string): Promise<boolean> {
  try {
    await assertNoSymlinks(path.dirname(root), root);
    for (const [relativePath, expected] of Object.entries(entry.integrity)) {
      assertSafeRelativePath(relativePath, `integrity key '${relativePath}'`);
      const target = path.resolve(root, ...relativePath.split("/"));
      await assertNoSymlinks(root, target);
      const bytes = await readFile(target);
      if (sha256Hex(new Uint8Array(bytes)) !== expected) return false;
    }
    const manifestBytes = await readFile(path.join(root, "manifest.json"));
    return isSameManifest(entry, parseLocalManifest(new Uint8Array(manifestBytes), entry.kind));
  } catch {
    return false;
  }
}

/**
 * Materializes a signed remote package into the existing marketplace package
 * tree. Every byte is verified against the signed SHA-256 map before commit.
 */
export async function ensurePackageFiles(
  entry: MarketplaceEntry,
  env: NodeJS.ProcessEnv = process.env,
  options: MarketplaceFetchOptions = {},
): Promise<MaterializeResult> {
  if (entry.files === undefined) {
    return { root: getPackageDirectory(entry.kind, entry.id, entry.version, env), downloaded: false, verified: true };
  }
  if (entry.provenance === undefined) {
    throw new MarketplaceValidationError("remote package files require verified provenance");
  }

  const root = getPackageDirectory(entry.kind, entry.id, entry.version, env);
  await mkdir(path.dirname(root), { recursive: true });

  try {
    await assertNoSymlinks(path.dirname(root), root);
    if (await directoryIsValid(entry, root)) {
      return { root, downloaded: false, verified: true };
    }
    await rm(root, { recursive: true, force: true });
  } catch (error) {
    if (error instanceof MarketplaceValidationError) throw error;
    throw error;
  }

  const staging = `${root}.staging-${process.pid}-${Date.now()}`;
  await mkdir(staging, { recursive: true });
  try {
    let totalBytes = 0;
    for (const relativePath of Object.keys(entry.files).sort()) {
      assertSafeRelativePath(relativePath, `remote file '${relativePath}'`);
      const expected = entry.integrity[relativePath];
      if (expected === undefined) {
        throw new MarketplaceValidationError(`missing integrity hash for remote file: ${relativePath}`);
      }
      const bytes = await fetchBytes(entry.files[relativePath] ?? "", options);
      totalBytes += bytes.byteLength;
      const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
      if (totalBytes > maxBytes) {
        throw new MarketplaceValidationError(`remote package exceeds the ${maxBytes} byte limit`);
      }
      if (sha256Hex(bytes) !== expected) {
        throw new MarketplaceValidationError(`integrity mismatch while fetching: ${relativePath}`);
      }
      const target = path.resolve(staging, ...relativePath.split("/"));
      await assertSafeRelativePath(relativePath, `remote file '${relativePath}'`);
      if (!target.toLowerCase().startsWith(staging.toLowerCase() + path.sep.toLowerCase())) {
        throw new MarketplaceValidationError(`remote file escapes the package root: ${relativePath}`);
      }
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }

    const manifestPath = path.join(staging, "manifest.json");
    const manifest = parseLocalManifest(
      new Uint8Array(await readFile(manifestPath)),
      entry.kind,
    );
    if (!isSameManifest(entry, manifest)) {
      throw new MarketplaceValidationError("remote manifest does not match the signed catalog entry");
    }
    await assertRealDirectory(path.dirname(staging), staging, "staged remote package");
    await rename(staging, root);
    await assertNoSymlinks(path.dirname(root), root);
    return { root, downloaded: true, verified: true };
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

function newest(candidates: readonly MarketplaceEntry[]): MarketplaceEntry | undefined {
  return candidates.reduce<MarketplaceEntry | undefined>((best, entry) => {
    if (best === undefined) return entry;
    const left = entry.version.split(".").map((part) => Number(part) || 0);
    const right = best.version.split(".").map((part) => Number(part) || 0);
    for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
      const difference = (left[index] ?? 0) - (right[index] ?? 0);
      if (difference > 0) return entry;
      if (difference < 0) return best;
    }
    return best;
  }, undefined);
}

/** Materializes a remote target and its declared dependencies before normal validation. */
export async function preparePackageFiles(
  catalog: LocalCatalog,
  target: MarketplaceEntry,
  options: MarketplaceFetchOptions & { env?: NodeJS.ProcessEnv } = {},
): Promise<number> {
  const env = options.env ?? process.env;
  const queue: MarketplaceEntry[] = [target];
  const visited = new Set<string>();
  let materialized = 0;

  while (queue.length > 0) {
    const entry = queue.shift();
    if (entry === undefined) break;
    const key = `${entry.kind}/${entry.id}@${entry.version}`;
    if (visited.has(key)) continue;
    visited.add(key);

    const result = await ensurePackageFiles(entry, env, options);
    if (result.downloaded) materialized += 1;

    const localManifest = parseLocalManifest(
      new Uint8Array(await readFile(path.join(result.root, "manifest.json"))),
      entry.kind,
    );
    const dependencyIds = [
      ...entry.dependencies.filter((dependency) => dependency.kind === entry.kind),
      ...localManifest.requires.map((id) => ({ id, version: null })),
    ];
    for (const dependency of dependencyIds) {
      const safeId = entry.kind === "theme" ? isSafeThemeId(dependency.id) : isSafeExtensionId(dependency.id);
      if (!safeId) continue;
      const candidates = catalog.entries.filter(
        (candidate) => candidate.kind === entry.kind && candidate.id === dependency.id,
      );
      const matching = dependency.version === null
        ? newest(candidates)
        : candidates.find((candidate) => candidate.version === dependency.version);
      if (matching !== undefined) queue.push(matching);
    }
  }
  return materialized;
}
