import { atomicWriteJson, ensureDirectory, ok, parseVersion, readTextFile } from "@stremiox/core";
import { open } from "node:fs/promises";
import path from "node:path";
import { contextFromDetection } from "./detector.js";
import { MarketplaceValidationError } from "./errors.js";
import {
  getAuditLogPath,
  getCatalogPath,
  getInstalledPath,
  getRemoteSnapshotsPath,
  getSourcesPath,
} from "./paths.js";
import {
  MARKETPLACE_SCHEMA_VERSION,
  type AuditAction,
  type AuditDecision,
  type AuditEntry,
  type CatalogSnapshotsFile,
  type CatalogSourcesFile,
  type InstalledRegistry,
  type LocalCatalog,
  type MarketplaceCommonOptions,
  type MarketplaceContext,
  type MarketplaceKind,
} from "./types.js";
import { loadInstalled } from "./validation.js";

export async function writeCatalog(
  catalog: LocalCatalog,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await atomicWriteJson(getCatalogPath(env), catalog);
}

export async function writeSources(
  sources: CatalogSourcesFile,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await atomicWriteJson(getSourcesPath(env), sources);
}

export async function writeInstalled(
  registry: InstalledRegistry,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await atomicWriteJson(getInstalledPath(env), registry);
}

export async function writeSnapshots(
  snapshots: CatalogSnapshotsFile,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await atomicWriteJson(getRemoteSnapshotsPath(env), snapshots);
}

/** Append-only JSONL; existing entries are never rewritten. */
export async function appendAudit(
  entry: AuditEntry,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const target = getAuditLogPath(env);
  await ensureDirectory(path.dirname(target));
  const handle = await open(target, "a");
  try {
    await handle.writeFile(`${JSON.stringify(entry)}\n`, "utf8");
  } finally {
    await handle.close();
  }
}

function isAuditEntry(value: unknown): value is AuditEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Partial<AuditEntry>;
  return entry.version === MARKETPLACE_SCHEMA_VERSION &&
    typeof entry.at === "string" &&
    typeof entry.action === "string" &&
    typeof entry.source === "string" &&
    typeof entry.digest === "string" &&
    typeof entry.decision === "string";
}

/** Newest-first audit reader for the integrated GUI. Malformed tail lines are ignored. */
export async function readAuditLog(options: {
  env?: NodeJS.ProcessEnv;
  limit?: number;
} = {}): Promise<import("@stremiox/core").OperationResult<AuditEntry[]>> {
  const env = options.env ?? process.env;
  const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 50)));
  let text: string;
  try {
    text = await readTextFile(getAuditLogPath(env));
  } catch {
    return ok([], "No marketplace audit entries yet");
  }
  const entries: AuditEntry[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/).reverse()) {
    if (line.trim() === "") continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isAuditEntry(parsed)) entries.push(parsed);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
    if (entries.length >= limit) break;
  }
  return ok(entries, `${entries.length} audit entry(s)${skipped > 0 ? `, ${skipped} skipped` : ""}`);
}

export function createAuditEntry(options: {
  action: AuditAction;
  source: string;
  digest: string;
  decision: AuditDecision;
  id?: string | null;
  kind?: MarketplaceKind | null;
  fromVersion?: string | null;
  toVersion?: string | null;
  reason?: string | null;
}): AuditEntry {
  return {
    version: MARKETPLACE_SCHEMA_VERSION,
    at: new Date().toISOString(),
    action: options.action,
    source: options.source,
    digest: options.digest,
    decision: options.decision,
    id: options.id ?? null,
    kind: options.kind ?? null,
    fromVersion: options.fromVersion ?? null,
    toVersion: options.toVersion ?? null,
    reason: options.reason ?? null,
  };
}

/** Resolves the detector-shaped context from installed.json and optional CLI overrides. */
export async function resolveCompatibilityContext(
  options: MarketplaceCommonOptions,
  persistOverride: boolean,
): Promise<MarketplaceContext> {
  const env = options.env ?? process.env;
  const installed = await loadInstalled(env);
  const detected = options.detection === undefined ? undefined : contextFromDetection(options.detection);
  const shellVersion = options.compatibility?.shellVersion !== undefined
    ? options.compatibility.shellVersion
    : detected?.shellVersion ?? installed.context.shellVersion;
  const uiBuild = options.compatibility?.uiBuild !== undefined
    ? options.compatibility.uiBuild
    : installed.context.uiBuild;

  if (shellVersion !== null && !parseVersion(shellVersion)) {
    throw new MarketplaceValidationError(`invalid shell version in compatibility context: ${shellVersion}`);
  }
  if (uiBuild !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(uiBuild)) {
    throw new MarketplaceValidationError(`invalid UI build in compatibility context: ${uiBuild}`);
  }

  const context: MarketplaceContext = {
    version: MARKETPLACE_SCHEMA_VERSION,
    shellVersion,
    uiBuild,
    updatedAt: new Date().toISOString(),
  };
  if (persistOverride && options.compatibility !== undefined) {
    await writeInstalled({ ...installed, context }, env);
  }
  return context;
}
