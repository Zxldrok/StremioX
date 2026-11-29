import { parseVersion, parseVersionRange, readJsonFile, hashFile, isFile } from "@stremiox/core";
import {
  checkExtensionCompatibility,
  isSafeExtensionId,
  parseExtensionManifest,
} from "@stremiox/extensions";
import {
  checkThemeCompatibility,
  isSafeThemeId,
  parseThemeManifest,
} from "@stremiox/themes";
import { lstat } from "node:fs/promises";
import path from "node:path";
import { hashText } from "@stremiox/core";
import { MarketplaceValidationError } from "./errors.js";
import { getCatalogPath, getInstalledPath, getSourcesPath } from "./paths.js";
import { resolveEntryRoot, assertSafeRelativePath, normalizeIntegrityHash } from "./security.js";
import {
  MARKETPLACE_SCHEMA_VERSION,
  type CatalogSource,
  type CatalogSourcesFile,
  type InstalledPackageRecord,
  type InstalledRegistry,
  type LocalCatalog,
  type MarketplaceCompatibility,
  type MarketplaceContext,
  type MarketplaceDependency,
  type MarketplaceEntry,
  type MarketplaceKind,
  type MarketplaceTrust,
  type ResolvedPackage,
} from "./types.js";

const TRUST_LEVELS: readonly MarketplaceTrust[] = ["local", "community", "verified"];
const SCREENSHOT_EXTENSIONS = new Set([".gif", ".jpeg", ".jpg", ".png", ".svg", ".webp"]);

type AnyManifest =
  | ReturnType<typeof parseThemeManifest>
  | ReturnType<typeof parseExtensionManifest>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(
  value: unknown,
  label: string,
  maxLength: number,
  options: { required?: boolean } = {},
): string | null {
  if (value === undefined || value === null) {
    if (options.required) throw new MarketplaceValidationError(`${label} is required`);
    return null;
  }
  if (typeof value !== "string") throw new MarketplaceValidationError(`${label} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    if (options.required) throw new MarketplaceValidationError(`${label} must not be empty`);
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new MarketplaceValidationError(`${label} exceeds ${maxLength} characters`);
  }
  return trimmed;
}

function readKind(value: unknown, label: string): MarketplaceKind {
  if (value !== "theme" && value !== "extension") {
    throw new MarketplaceValidationError(`${label} must be 'theme' or 'extension'`);
  }
  return value;
}

function isSafeId(kind: MarketplaceKind, id: string): boolean {
  return kind === "theme" ? isSafeThemeId(id) : isSafeExtensionId(id);
}

function assertSafeId(kind: MarketplaceKind, id: string, label: string): string {
  if (!isSafeId(kind, id)) throw new MarketplaceValidationError(`${label} is not a safe ${kind} id`);
  return id;
}

function parseIntegrity(value: unknown): Record<string, string> {
  if (!isRecord(value)) throw new MarketplaceValidationError("integrity must be an object");
  const result: Record<string, string> = {};
  for (const [key, rawHash] of Object.entries(value)) {
    const file = assertSafeRelativePath(key, `integrity key '${key}'`);
    const digest = normalizeIntegrityHash(rawHash, `integrity['${file}']`);
    if (result[file] !== undefined) {
      throw new MarketplaceValidationError(`integrity contains duplicate path: ${file}`);
    }
    result[file] = digest;
  }
  return result;
}

function parseCompatibility(value: unknown): MarketplaceCompatibility {
  if (!isRecord(value)) throw new MarketplaceValidationError("compatibility must be an object");
  const shellRange = readText(value.stremioShellRange, "compatibility.stremioShellRange", 120, {
    required: true,
  }) ?? "";
  if (!parseVersionRange(shellRange)) {
    throw new MarketplaceValidationError("compatibility.stremioShellRange is not a supported version range");
  }
  const uiBuild = readText(value.stremioUiBuild, "compatibility.stremioUiBuild", 64);
  if (uiBuild !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(uiBuild)) {
    throw new MarketplaceValidationError("compatibility.stremioUiBuild contains unsupported characters");
  }
  let serverHash: string | null = null;
  if (value.serverHash !== undefined && value.serverHash !== null) {
    serverHash = normalizeIntegrityHash(value.serverHash, "compatibility.serverHash");
  }
  return { stremioShellRange: shellRange, stremioUiBuild: uiBuild, serverHash };
}

function parseDependencies(value: unknown, fallbackKind: MarketplaceKind): MarketplaceDependency[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new MarketplaceValidationError("dependencies must be an array");
  const result: MarketplaceDependency[] = [];
  for (const [index, item] of value.entries()) {
    if (!isRecord(item)) throw new MarketplaceValidationError(`dependencies[${index}] must be an object`);
    const kind = item.kind === undefined ? fallbackKind : readKind(item.kind, `dependencies[${index}].kind`);
    const id = assertSafeId(
      kind,
      readText(item.id, `dependencies[${index}].id`, 64, { required: true }) ?? "",
      `dependencies[${index}].id`,
    );
    const versionText = readText(item.version, `dependencies[${index}].version`, 32);
    if (versionText !== null && !parseVersion(versionText)) {
      throw new MarketplaceValidationError(`dependencies[${index}].version is invalid`);
    }
    if (result.some((dependency) => dependency.id === id && dependency.kind === kind)) {
      throw new MarketplaceValidationError(`dependencies contains duplicate: ${kind}/${id}`);
    }
    result.push({ id, kind, version: versionText });
  }
  return result;
}

function parseScreenshots(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new MarketplaceValidationError("screenshots must be an array");
  const result: string[] = [];
  for (const [index, item] of value.entries()) {
    const relativePath = assertSafeRelativePath(
      readText(item, `screenshots[${index}]`, 200, { required: true }) ?? "",
      `screenshots[${index}]`,
    );
    const extension = path.posix.extname(relativePath).toLowerCase();
    if (!SCREENSHOT_EXTENSIONS.has(extension)) {
      throw new MarketplaceValidationError(`screenshots[${index}] is not a supported image path`);
    }
    if (result.includes(relativePath)) {
      throw new MarketplaceValidationError(`screenshots contains duplicate path: ${relativePath}`);
    }
    result.push(relativePath);
  }
  return result;
}

export function parseMarketplaceEntry(value: unknown, index: number): MarketplaceEntry {
  if (!isRecord(value)) throw new MarketplaceValidationError(`entries[${index}] must be an object`);
  const label = `entries[${index}]`;
  const kind = readKind(value.kind, `${label}.kind`);
  const id = assertSafeId(
    kind,
    readText(value.id, `${label}.id`, 64, { required: true }) ?? "",
    `${label}.id`,
  );
  const version = readText(value.version, `${label}.version`, 32, { required: true }) ?? "";
  if (!parseVersion(version)) throw new MarketplaceValidationError(`${label}.version is invalid`);

  const publishedAt = readText(value.publishedAt, `${label}.publishedAt`, 40, { required: true }) ?? "";
  if (Number.isNaN(Date.parse(publishedAt))) {
    throw new MarketplaceValidationError(`${label}.publishedAt must be an ISO date`);
  }

  const trustText = readText(value.trust, `${label}.trust`, 32, { required: true }) ?? "";
  if (!TRUST_LEVELS.includes(trustText as MarketplaceTrust)) {
    throw new MarketplaceValidationError(`${label}.trust is not a supported trust level`);
  }

  const size = value.size;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0 || size > 64 * 1024 * 1024) {
    throw new MarketplaceValidationError(`${label}.size must be a byte count between 0 and 64 MiB`);
  }

  const source = value.source === undefined || value.source === null
    ? null
    : assertSafeRelativePath(readText(value.source, `${label}.source`, 300, { required: true }) ?? "", `${label}.source`);
  if (source !== null && !source.startsWith("packages/")) {
    throw new MarketplaceValidationError(`${label}.source must start with 'packages/'`);
  }
  const localDirectory = value.localDirectory === undefined || value.localDirectory === null
    ? null
    : readText(value.localDirectory, `${label}.localDirectory`, 300, { required: true });
  if ((source === null) === (localDirectory === null)) {
    throw new MarketplaceValidationError(`${label} must declare exactly one of source or localDirectory`);
  }

  const entry: MarketplaceEntry = {
    kind,
    id,
    name: readText(value.name, `${label}.name`, 120, { required: true }) ?? "",
    version,
    author: readText(value.author, `${label}.author`, 120),
    description: readText(value.description, `${label}.description`, 500),
    publisher: readText(value.publisher, `${label}.publisher`, 120),
    license: readText(value.license, `${label}.license`, 80),
    homepage: readText(value.homepage, `${label}.homepage`, 300),
    category: readText(value.category, `${label}.category`, 80),
    changelog: readText(value.changelog, `${label}.changelog`, 2000),
    publishedAt,
    size,
    trust: trustText as MarketplaceTrust,
    screenshots: parseScreenshots(value.screenshots),
    integrity: parseIntegrity(value.integrity),
    compatibility: parseCompatibility(value.compatibility),
    dependencies: parseDependencies(value.dependencies, kind),
    source,
    localDirectory,
  };
  return entry;
}

export function parseLocalCatalog(value: unknown): LocalCatalog {
  if (!isRecord(value)) throw new MarketplaceValidationError("catalog must be a JSON object");
  if (value.version !== MARKETPLACE_SCHEMA_VERSION) {
    throw new MarketplaceValidationError(`unsupported catalog version: ${String(value.version)}`);
  }
  if (!Array.isArray(value.entries)) throw new MarketplaceValidationError("catalog entries must be an array");

  const entries = value.entries.map((raw, index) => parseMarketplaceEntry(raw, index));
  const ids = new Map<string, MarketplaceKind>();
  const versions = new Set<string>();
  for (const entry of entries) {
    const previousKind = ids.get(entry.id);
    if (previousKind !== undefined && previousKind !== entry.kind) {
      throw new MarketplaceValidationError(
        `duplicate id '${entry.id}' across kinds: ${previousKind} and ${entry.kind}`,
      );
    }
    ids.set(entry.id, entry.kind);
    const key = `${entry.kind}/${entry.id}@${entry.version}`;
    if (versions.has(key)) throw new MarketplaceValidationError(`duplicate catalog entry: ${key}`);
    versions.add(key);
  }

  return {
    version: MARKETPLACE_SCHEMA_VERSION,
    name: readText(value.name, "catalog.name", 120) ?? "Local StremioX catalog",
    updatedAt: readText(value.updatedAt, "catalog.updatedAt", 40) ?? new Date(0).toISOString(),
    entries,
  };
}

export function parseCatalogSources(value: unknown): CatalogSourcesFile {
  if (!isRecord(value)) throw new MarketplaceValidationError("sources file must be a JSON object");
  if (value.version !== MARKETPLACE_SCHEMA_VERSION) {
    throw new MarketplaceValidationError(`unsupported sources version: ${String(value.version)}`);
  }
  if (!Array.isArray(value.sources)) throw new MarketplaceValidationError("sources must be an array");
  const names = new Set<string>();
  const sources: CatalogSource[] = [];
  for (const [index, item] of value.sources.entries()) {
    if (!isRecord(item)) throw new MarketplaceValidationError(`sources[${index}] must be an object`);
    const name = readText(item.name, `sources[${index}].name`, 64, { required: true }) ?? "";
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(name)) {
      throw new MarketplaceValidationError(`sources[${index}].name is not a safe slug`);
    }
    if (names.has(name)) throw new MarketplaceValidationError(`duplicate source name: ${name}`);
    names.add(name);
    sources.push({
      name,
      url: readText(item.url, `sources[${index}].url`, 500, { required: true }) ?? "",
      enabled: item.enabled !== false,
      addedAt: readText(item.addedAt, `sources[${index}].addedAt`, 40) ?? new Date(0).toISOString(),
    });
  }
  return { version: MARKETPLACE_SCHEMA_VERSION, sources };
}

export function parseInstalledRegistry(value: unknown): InstalledRegistry {
  if (!isRecord(value)) throw new MarketplaceValidationError("installed file must be a JSON object");
  if (value.version !== MARKETPLACE_SCHEMA_VERSION) {
    throw new MarketplaceValidationError(`unsupported installed version: ${String(value.version)}`);
  }
  const rawContext = isRecord(value.context) ? value.context : {};
  const context: MarketplaceContext = {
    version: MARKETPLACE_SCHEMA_VERSION,
    shellVersion: readText(rawContext.shellVersion, "context.shellVersion", 32),
    uiBuild: readText(rawContext.uiBuild, "context.uiBuild", 64),
    updatedAt: readText(rawContext.updatedAt, "context.updatedAt", 40) ?? new Date(0).toISOString(),
  };
  const rawPackages = value.packages === undefined ? [] : value.packages;
  if (!Array.isArray(rawPackages)) throw new MarketplaceValidationError("installed packages must be an array");
  const packages: InstalledPackageRecord[] = [];
  const ids = new Set<string>();
  for (const [index, item] of rawPackages.entries()) {
    if (!isRecord(item)) throw new MarketplaceValidationError(`installed packages[${index}] must be an object`);
    const kind = readKind(item.kind, `installed packages[${index}].kind`);
    const id = assertSafeId(
      kind,
      readText(item.id, `installed packages[${index}].id`, 64, { required: true }) ?? "",
      `installed packages[${index}].id`,
    );
    if (ids.has(id)) throw new MarketplaceValidationError(`duplicate installed id: ${id}`);
    ids.add(id);
    packages.push({
      id,
      kind,
      version: readText(item.version, `installed packages[${index}].version`, 32, { required: true }) ?? "",
      source: readText(item.source, `installed packages[${index}].source`, 200) ?? "local",
      digest: normalizeIntegrityHash(item.digest, `installed packages[${index}].digest`),
      packagePath: readText(item.packagePath, `installed packages[${index}].packagePath`, 300, { required: true }) ?? "",
      installedAt: readText(item.installedAt, `installed packages[${index}].installedAt`, 40) ?? new Date(0).toISOString(),
    });
  }
  return { version: MARKETPLACE_SCHEMA_VERSION, context, packages };
}

export async function entryDigest(entry: MarketplaceEntry): Promise<string> {
  return hashText(JSON.stringify({
    kind: entry.kind,
    id: entry.id,
    version: entry.version,
    source: entry.source,
    localDirectory: entry.localDirectory,
    integrity: entry.integrity,
  }));
}

async function assertRegularFile(target: string, label: string): Promise<void> {
  const info = await lstat(target);
  if (info.isSymbolicLink()) {
    throw new MarketplaceValidationError(`symlinks are not allowed: ${label}`);
  }
  if (!(await isFile(target))) {
    throw new MarketplaceValidationError(`missing file: ${label}`);
  }
}

function manifestFiles(manifest: AnyManifest): string[] {
  if ("entrypoint" in manifest) {
    return [manifest.entrypoint, ...manifest.files.css, ...manifest.files.assets];
  }
  return [...manifest.files.css, ...manifest.files.assets];
}

export interface ValidatePackageOptions {
  /** `false` reports compatibility issues instead of throwing (used by read-only `show`). */
  enforceCompatibility?: boolean;
}

/** Full package validation: safe source, manifest parser, integrity, screenshots and compatibility. */
export async function validatePackage(
  entry: MarketplaceEntry,
  context: MarketplaceContext,
  env: NodeJS.ProcessEnv = process.env,
  options: ValidatePackageOptions = {},
): Promise<ResolvedPackage> {
  const root = await resolveEntryRoot(entry, env);
  let manifest: AnyManifest;
  try {
    const raw = await readJsonFile<unknown>(path.join(root, "manifest.json"));
    manifest = entry.kind === "theme" ? parseThemeManifest(raw) : parseExtensionManifest(raw);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new MarketplaceValidationError(`invalid ${entry.kind} manifest: ${reason}`);
  }
  if (manifest.id !== entry.id || manifest.version !== entry.version) {
    throw new MarketplaceValidationError("catalog id/version does not match the package manifest");
  }
  if (
    manifest.stremioShellRange !== entry.compatibility.stremioShellRange ||
    manifest.stremioUiBuild !== entry.compatibility.stremioUiBuild
  ) {
    throw new MarketplaceValidationError("catalog compatibility does not match the package manifest");
  }

  const files = manifestFiles(manifest);
  const declared = new Set([...files, ...entry.screenshots]);
  const integrityKeys = Object.keys(entry.integrity);
  if (integrityKeys.length === 0) throw new MarketplaceValidationError("integrity map is empty");
  for (const key of integrityKeys) {
    if (!declared.has(key)) {
      throw new MarketplaceValidationError(`integrity references an undeclared file: ${key}`);
    }
  }
  for (const file of declared) {
    if (entry.integrity[file] === undefined) {
      throw new MarketplaceValidationError(`missing integrity hash for: ${file}`);
    }
  }

  for (const relativePath of declared) {
    assertSafeRelativePath(relativePath, `declared file '${relativePath}'`);
    const target = path.resolve(root, ...relativePath.split("/"));
    if (!target.toLowerCase().startsWith(root.toLowerCase() + path.sep.toLowerCase())) {
      throw new MarketplaceValidationError(`declared file escapes the package root: ${relativePath}`);
    }
    await assertRegularFile(target, relativePath);
    const actual = await hashFile(target);
    if (actual !== entry.integrity[relativePath]) {
      throw new MarketplaceValidationError(`integrity mismatch: ${relativePath}`);
    }
  }

  const compatibility = entry.kind === "theme"
    ? checkThemeCompatibility(manifest as ReturnType<typeof parseThemeManifest>, context)
    : checkExtensionCompatibility(manifest as ReturnType<typeof parseExtensionManifest>, context);
  if (!compatibility.compatible && options.enforceCompatibility !== false) {
    throw new MarketplaceValidationError(`incompatible: ${compatibility.issues.join("; ")}`);
  }

  return {
    entry,
    root,
    manifest,
    screenshotPaths: entry.screenshots.map((screenshot) =>
      path.resolve(root, ...screenshot.split("/")),
    ),
    compatibilityIssues: compatibility.issues,
    digest: await entryDigest(entry),
  };
}

/** Reusable loaders with fail-closed parsing. */
export async function loadCatalog(env: NodeJS.ProcessEnv = process.env): Promise<LocalCatalog> {
  try {
    return parseLocalCatalog(await readJsonFile<unknown>(getCatalogPath(env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        version: MARKETPLACE_SCHEMA_VERSION,
        name: "Local StremioX catalog",
        updatedAt: new Date(0).toISOString(),
        entries: [],
      };
    }
    throw error;
  }
}

export async function loadSources(env: NodeJS.ProcessEnv = process.env): Promise<CatalogSourcesFile> {
  try {
    return parseCatalogSources(await readJsonFile<unknown>(getSourcesPath(env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { version: MARKETPLACE_SCHEMA_VERSION, sources: [] };
    }
    throw error;
  }
}

export async function loadInstalled(env: NodeJS.ProcessEnv = process.env): Promise<InstalledRegistry> {
  try {
    return parseInstalledRegistry(await readJsonFile<unknown>(getInstalledPath(env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        version: MARKETPLACE_SCHEMA_VERSION,
        context: {
          version: MARKETPLACE_SCHEMA_VERSION,
          shellVersion: null,
          uiBuild: null,
          updatedAt: new Date(0).toISOString(),
        },
        packages: [],
      };
    }
    throw error;
  }
}
