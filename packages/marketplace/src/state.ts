import { atomicWriteJson, ensureDirectory, ok, parseVersion, readTextFile } from "@stremiox/core";
import {
  detectShellRuntime,
  resolveShellSourceUrl,
  type ShellRuntimeResult,
} from "@stremiox/detector";
import { open } from "node:fs/promises";
import path from "node:path";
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

/**
 * Shared resolver for the marketplace, CLI and overlay. An explicit override wins;
 * otherwise the version comes only from the shell runtime detector. Stored context
 * is never reused as a compatibility fact: if detection fails, the version stays
 * unknown instead of being silently replaced by a Desktop or historical value.
 */
export async function resolveRuntimeCompatibility(
  options: MarketplaceCommonOptions,
): Promise<{ context: MarketplaceContext; runtime: ShellRuntimeResult }> {
  const env = options.env ?? process.env;
  const override = options.compatibility;
  const sourceUrl = options.shellSourceUrl ??
    options.detection?.installation?.shellSourceUrl ??
    resolveShellSourceUrl({ env });
  let runtime: ShellRuntimeResult;
  if (override?.shellVersion !== undefined || override?.uiBuild !== undefined) {
    runtime = {
      status: "override",
      message: `Compatibility context supplied explicitly (shell ${override.shellVersion ?? "unknown"}, build ${override.uiBuild ?? "unknown"})`,
      shellVersion: override.shellVersion ?? null,
      uiBuild: override.uiBuild ?? null,
      sourceUrl,
      evidence: { htmlSha256: null, bundleSha256: null },
      warnings: [],
    };
  } else {
    runtime = await detectShellRuntime({
      env,
      sourceUrl,
      ...(options.shellFetcher ? { fetcher: options.shellFetcher } : {}),
    });
  }
  const detected = runtime.status !== "unknown";
  const shellVersion = detected ? runtime.shellVersion : null;
  const uiBuild = detected ? runtime.uiBuild : null;

  if (shellVersion !== null && !parseVersion(shellVersion)) {
    throw new MarketplaceValidationError(`invalid shell version in compatibility context: ${shellVersion}`);
  }
  if (uiBuild !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(uiBuild)) {
    throw new MarketplaceValidationError(`invalid UI build in compatibility context: ${uiBuild}`);
  }

  return {
    context: {
      version: MARKETPLACE_SCHEMA_VERSION,
      shellVersion,
      uiBuild,
      updatedAt: new Date().toISOString(),
    },
    runtime,
  };
}

/** Resolves the detector-shaped context for install/update, optionally persisting it. */
export async function resolveCompatibilityContext(
  options: MarketplaceCommonOptions,
  persist: boolean,
): Promise<MarketplaceContext> {
  const env = options.env ?? process.env;
  const { context } = await resolveRuntimeCompatibility(options);
  if (persist && options.compatibility !== undefined) {
    const installed = await loadInstalled(env);
    await writeInstalled({ ...installed, context }, env);
  }
  return context;
}
