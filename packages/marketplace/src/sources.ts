import { fail, hashText, ok, type OperationResult } from "@stremiox/core";
import { MarketplaceValidationError } from "./errors.js";
import { failureStatus, recordRejection } from "./install.js";
import { normalizeKeyId, normalizePublicKeys } from "./keys.js";
import { getDefaultSources } from "./default-sources.js";
import { fetchRemoteCatalog, loadSnapshots } from "./remote.js";
import { assertSafeSourceUrl } from "./security.js";
import {
  appendAudit,
  createAuditEntry,
  writeSnapshots,
  writeSources,
} from "./state.js";
import {
  MARKETPLACE_SCHEMA_VERSION,
  type CatalogSource,
  type CatalogSnapshotsFile,
  type CatalogSourcesFile,
  type MarketplaceFetchOptions,
  type SourceRefreshOutcome,
  type SourceTrust,
  type SourcesRefreshResult,
} from "./types.js";
import { loadSources, parseCatalogSources } from "./validation.js";

export interface AddSourceOptions extends MarketplaceFetchOptions {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  label?: string;
  homepage?: string;
  trust?: SourceTrust;
  keyId?: string;
  publicKey?: string;
  publicKeys?: Record<string, string>;
  minSignatures?: number;
  priority?: number;
}

export interface RefreshSourcesOptions extends MarketplaceFetchOptions {
  /** Set to false for read-only dry runs (still fetches, but never writes snapshots). */
  write?: boolean;
}

export async function listSources(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<CatalogSource[]>> {
  try {
    const sources = await loadSources(env);
    return ok(sources.sources, `${sources.sources.length} catalog source(s)`);
  } catch (error) {
    return fail(failureStatus(error), error instanceof Error ? error.message : String(error));
  }
}

function normalizeCandidate(
  name: string,
  url: string,
  options: AddSourceOptions,
): CatalogSource {
  const rawKeys = options.publicKeys ?? (
    options.keyId !== undefined && options.publicKey !== undefined
      ? { [options.keyId]: options.publicKey }
      : undefined
  );
  const publicKeys = normalizePublicKeys(rawKeys, "publicKeys");
  if (Object.keys(publicKeys).length === 0) {
    throw new MarketplaceValidationError("a remote source requires at least one pinned Ed25519 public key");
  }
  if (options.keyId !== undefined && options.publicKey !== undefined && rawKeys !== undefined && options.publicKeys !== undefined) {
    throw new MarketplaceValidationError("use either --key-id with --public-key or --public-keys, not both");
  }
  const minSignatures = options.minSignatures ?? 1;
  if (minSignatures > Object.keys(publicKeys).length) {
    throw new MarketplaceValidationError("minSignatures cannot exceed the number of pinned keys");
  }
  const raw: CatalogSourcesFile = {
    version: MARKETPLACE_SCHEMA_VERSION,
    sources: [{
      name,
      url,
      enabled: true,
      addedAt: new Date().toISOString(),
      ...(options.label === undefined ? {} : { label: options.label }),
      ...(options.homepage === undefined ? {} : { homepage: options.homepage }),
      trust: options.trust ?? "community",
      publicKeys,
      minSignatures,
      priority: options.priority ?? 0,
    }],
  };
  const parsed = parseCatalogSources(raw);
  const source = parsed.sources[0];
  if (source === undefined) throw new MarketplaceValidationError("source normalization failed");
  return source;
}

export async function addSource(
  name: string,
  url: string,
  options: AddSourceOptions = {},
): Promise<OperationResult<CatalogSource>> {
  const env = options.env ?? process.env;
  const digest = await hashText(`sources/add/${name}/${url}`);
  try {
    if (options.confirmed !== true) {
      await recordRejection("sources-add", { env }, {
        id: name,
        digest,
        reason: "sources add requires --confirm",
      });
      return fail("cancelled", "Marketplace sources add requires --confirm");
    }
    const normalizedName = name.trim().toLowerCase();
    const source = normalizeCandidate(normalizedName, assertSafeSourceUrl(url), options);
    const sources = await loadSources(env);
    if (sources.sources.some((item) => item.name === source.name)) {
      return fail("cancelled", `Source '${source.name}' already exists`);
    }
    await writeSources(
      { version: MARKETPLACE_SCHEMA_VERSION, sources: [...sources.sources, source] },
      env,
    );
    await appendAudit(createAuditEntry({
      action: "sources-add",
      source: source.url,
      digest,
      decision: "accepted",
      id: source.name,
      reason: `source recorded with ${Object.keys(source.publicKeys).length} pinned key(s)`,
    }), env);
    return ok(source, `Source '${source.name}' recorded`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejection("sources-add", { env }, { id: name, digest, reason: message });
    return fail(failureStatus(error), message);
  }
}

/** Adds the built-in signed community source published in this repository. */
export async function addDefaultSources(
  options: { env?: NodeJS.ProcessEnv; confirmed?: boolean } = {},
): Promise<OperationResult<CatalogSource[]>> {
  const env = options.env ?? process.env;
  const digest = await hashText("sources/add-default");
  try {
    if (options.confirmed !== true) {
      return fail("cancelled", "Marketplace sources add-default requires --confirm");
    }
    const existing = await loadSources(env);
    const added: CatalogSource[] = [];
    for (const candidate of getDefaultSources()) {
      const normalized = normalizeCandidate(
        candidate.name,
        candidate.url,
        {
          ...(candidate.label === undefined || candidate.label === null
            ? {}
            : { label: candidate.label }),
          ...(candidate.homepage === undefined || candidate.homepage === null
            ? {}
            : { homepage: candidate.homepage }),
          trust: candidate.trust,
          publicKeys: candidate.publicKeys,
          minSignatures: candidate.minSignatures,
          priority: candidate.priority,
        },
      );
      if (existing.sources.some((source) => source.name === normalized.name)) continue;
      existing.sources.push(normalized);
      added.push(normalized);
    }
    if (added.length > 0) {
      await writeSources(existing, env);
      await appendAudit(createAuditEntry({
        action: "sources-add",
        source: added.map((source) => source.url).join(", "),
        digest,
        decision: "accepted",
        id: added.map((source) => source.name).join(", "),
        reason: "built-in signed sources added with pinned keys",
      }), env);
    }
    return ok(added, added.length === 0 ? "Built-in sources were already registered" : `Added ${added.length} built-in source(s)`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejection("sources-add", { env }, { id: "default", digest, reason: message });
    return fail(failureStatus(error), message);
  }
}

export async function removeSource(
  name: string,
  options: { env?: NodeJS.ProcessEnv; confirmed?: boolean } = {},
): Promise<OperationResult<CatalogSource>> {
  const env = options.env ?? process.env;
  const digest = await hashText(`sources/remove/${name}`);
  try {
    if (options.confirmed !== true) {
      await recordRejection("sources-remove", { env }, {
        id: name,
        digest,
        reason: "sources remove requires --confirm",
      });
      return fail("cancelled", "Marketplace sources remove requires --confirm");
    }
    const sources = await loadSources(env);
    const source = sources.sources.find((item) => item.name === name);
    if (!source) return fail("cancelled", `Source '${name}' does not exist`);
    const snapshots = await loadSnapshots(env);
    await writeSources({
      version: MARKETPLACE_SCHEMA_VERSION,
      sources: sources.sources.filter((item) => item.name !== name),
    }, env);
    if (snapshots.snapshots.some((snapshot) => snapshot.source === name)) {
      await writeSnapshots({
        version: MARKETPLACE_SCHEMA_VERSION,
        snapshots: snapshots.snapshots.filter((snapshot) => snapshot.source !== name),
      }, env);
    }
    await appendAudit(createAuditEntry({
      action: "sources-remove",
      source: source.url,
      digest,
      decision: "accepted",
      id: name,
      reason: "source removed from local metadata",
    }), env);
    return ok(source, `Source '${name}' removed`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejection("sources-remove", { env }, { id: name, digest, reason: message });
    return fail(failureStatus(error), message);
  }
}

/**
 * Fetches every enabled source independently. A failed or malicious source
 * cannot replace a previously verified snapshot, and never blocks local use.
 */
export async function refreshSources(
  env: NodeJS.ProcessEnv = process.env,
  options: RefreshSourcesOptions = {},
): Promise<OperationResult<SourcesRefreshResult>> {
  try {
    const [sourcesFile, snapshotsFile] = await Promise.all([
      loadSources(env),
      loadSnapshots(env),
    ]);
    const snapshots = new Map(
      snapshotsFile.snapshots.map((snapshot) => [snapshot.source, snapshot]),
    );
    const enabled = sourcesFile.sources.filter((source) => source.enabled);
    const sourceNamesBefore = sourcesFile.sources.map((source) => source.name).sort();
    const outcomes: SourceRefreshOutcome[] = [];
    let fetched = 0;
    let updated = 0;

    for (const source of sourcesFile.sources) {
      if (!source.enabled) {
        outcomes.push({ source: source.name, url: source.url, status: "disabled", message: "source is disabled" });
        continue;
      }
      try {
        const verification = await fetchRemoteCatalog(source, options);
        fetched += 1;
        const previous = snapshots.get(source.name);
        if (previous?.envelopeDigest === verification.envelopeDigest) {
          outcomes.push({
            source: source.name,
            url: source.url,
            status: "unchanged",
            message: "catalog signature and content are unchanged",
            signatureCount: verification.provenance.signatureCount,
            catalogDigest: verification.envelopeDigest,
          });
          continue;
        }
        snapshots.set(source.name, {
          version: MARKETPLACE_SCHEMA_VERSION,
          source: source.name,
          url: source.url,
          envelopeDigest: verification.envelopeDigest,
          fetchedAt: verification.provenance.fetchedAt,
          provenance: verification.provenance,
          catalog: verification.catalog,
        });
        updated += 1;
        outcomes.push({
          source: source.name,
          url: source.url,
          status: "updated",
          message: `${verification.catalog.entries.length} verified package(s)`,
          signatureCount: verification.provenance.signatureCount,
          catalogDigest: verification.envelopeDigest,
        });
      } catch (error) {
        outcomes.push({
          source: source.name,
          url: source.url,
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const write = options.write !== false;
    if (write && updated > 0) {
      const current = await loadSources(env);
      const currentNames = current.sources.map((source) => source.name).sort();
      if (JSON.stringify(currentNames) !== JSON.stringify(sourceNamesBefore)) {
        return fail(
          "error",
          "Source list changed during refresh; no snapshot was written. Review sources and retry.",
        );
      }
      const activeNames = new Set(enabled.map((item) => item.name));
      const next: CatalogSnapshotsFile = {
        version: MARKETPLACE_SCHEMA_VERSION,
        snapshots: [...snapshots.values()]
          .filter((snapshot) => activeNames.has(snapshot.source))
          .sort((left, right) => left.source.localeCompare(right.source)),
      };
      await writeSnapshots(next, env);
      const after = await loadSources(env);
      if (JSON.stringify(after.sources.map((source) => source.name).sort()) !== JSON.stringify(sourceNamesBefore)) {
        return fail(
          "error",
          "Source list changed during snapshot write; the source list was not modified by refresh. Review sources and retry.",
        );
      }
    }
    if (write && outcomes.length > 0) {
      const accepted = updated > 0 || outcomes.some((outcome) => outcome.status === "unchanged");
      await appendAudit(createAuditEntry({
        action: "sources-refresh",
        source: sourcesFile.sources.map((source) => source.name).join(", "),
        digest: await hashText(canonicalSnapshotDigest(outcomes)),
        decision: accepted ? "accepted" : "rejected",
        id: null,
        reason: `${updated} updated, ${fetched} fetched, ${outcomes.filter((item) => item.status === "failed").length} failed`,
      }), env).catch(() => undefined);
    }

    const offline = enabled.length === 0 || fetched === 0;
    const reason = enabled.length === 0
      ? "No enabled remote sources; the local catalog remains in use."
      : offline
        ? "All enabled sources failed; cached snapshots and the local catalog remain in use."
        : `${fetched} source(s) verified, ${updated} snapshot(s) updated.`;
    return ok({ fetched, updated, offline, reason, outcomes }, reason);
  } catch (error) {
    return fail(failureStatus(error), error instanceof Error ? error.message : String(error));
  }
}

function canonicalSnapshotDigest(outcomes: readonly SourceRefreshOutcome[]): string {
  return JSON.stringify(outcomes.map((outcome) => [outcome.source, outcome.status, outcome.catalogDigest ?? null]));
}

export function assertSourceName(value: string): string {
  const normalized = value.trim().toLowerCase();
  normalizeKeyId(normalized, "source name");
  return normalized;
}
