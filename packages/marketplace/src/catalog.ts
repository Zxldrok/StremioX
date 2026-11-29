import {
  compareVersions,
  fail,
  ok,
  parseVersion,
  parseVersionRange,
  satisfiesRange,
  type OperationResult,
} from "@stremiox/core";
import { MarketplaceValidationError } from "./errors.js";
import { resolveRuntimeCompatibility } from "./state.js";
import { loadSnapshots } from "./remote.js";
import {
  type BrowseOptions,
  type CatalogScope,
  type LocalCatalog,
  type MarketplaceEntry,
  type MarketplaceEntryDetails,
  type MarketplaceOverview,
  type MarketplaceShowResult,
  type MarketplaceCommonOptions,
} from "./types.js";
import {
  loadCatalog,
  loadInstalled,
  loadSources,
  validatePackage,
} from "./validation.js";

function versionCompare(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (a && b) return compareVersions(b, a);
  return right.localeCompare(left);
}

function entryKey(entry: MarketplaceEntry): string {
  return `${entry.kind}/${entry.id}@${entry.version}`;
}

function sortEntries(entries: readonly MarketplaceEntry[]): MarketplaceEntry[] {
  return [...entries].sort((left, right) =>
    left.kind.localeCompare(right.kind) ||
    left.id.localeCompare(right.id) ||
    versionCompare(left.version, right.version),
  );
}

export interface EffectiveCatalogOptions {
  env?: NodeJS.ProcessEnv;
  scope?: CatalogScope;
  source?: string;
}

/**
 * Builds the read model used by every catalog-facing API. Local entries are
 * always available; verified snapshots are merged by priority without ever
 * rewriting `catalogs/local.json`.
 */
export async function loadEffectiveCatalog(
  options: EffectiveCatalogOptions = {},
): Promise<LocalCatalog> {
  const env = options.env ?? process.env;
  const scope = options.scope ?? "all";
  const [local, snapshots, sources] = await Promise.all([
    loadCatalog(env),
    loadSnapshots(env),
    loadSources(env),
  ]);
  if (scope === "local" || options.source === "local") return local;

  const activeSources = new Set(sources.sources.filter((source) => source.enabled).map((source) => source.name));
  const candidates = new Map<string, { entry: MarketplaceEntry; rank: number; order: number }>();
  let order = 0;
  if (scope !== "remote") {
    for (const entry of local.entries) {
      candidates.set(entryKey(entry), { entry, rank: 0, order: order += 1 });
    }
  }
  const selected = snapshots.snapshots
    .filter((snapshot) => activeSources.has(snapshot.source))
    .filter((snapshot) => options.source === undefined || snapshot.source === options.source)
    .sort((left, right) =>
      left.provenance.priority - right.provenance.priority ||
      left.source.localeCompare(right.source),
    );
  for (const snapshot of selected) {
    for (const entry of snapshot.catalog.entries) {
      const key = entryKey(entry);
      const previous = candidates.get(key);
      const rank = snapshot.provenance.priority;
      if (previous === undefined || rank >= previous.rank) {
        candidates.set(key, { entry, rank, order: order += 1 });
      }
    }
  }
  return {
    version: local.version,
    name: scope === "remote" ? "Verified remote catalogs" : "StremioX marketplace",
    updatedAt: local.updatedAt,
    entries: sortEntries([...candidates.values()].map((item) => item.entry)),
  };
}

function newest(candidates: readonly MarketplaceEntry[]): MarketplaceEntry {
  return candidates.reduce<MarketplaceEntry>(
    (best, entry) => (versionCompare(entry.version, best.version) > 0 ? entry : best),
    candidates[0] as MarketplaceEntry,
  );
}

/** Read-only catalog browsing with kind, scope and source filtering. */
export async function browseCatalog(
  options: BrowseOptions = {},
): Promise<OperationResult<MarketplaceEntry[]>> {
  try {
    const catalog = await loadEffectiveCatalog(options);
    const entries = catalog.entries
      .filter((entry) => options.kind === undefined || entry.kind === options.kind)
      .filter((entry) => options.source === undefined ||
        options.source === "local" ||
        entry.provenance?.source === options.source);
    return ok(entries, `${entries.length} catalog package(s)`);
  } catch (error) {
    return fail(
      error instanceof MarketplaceValidationError ? "incompatible" : "error",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** Full metadata for one catalog entry; screenshots are resolved to materialized local files. */
export async function showPackage(
  id: string,
  options: MarketplaceCommonOptions & EffectiveCatalogOptions = {},
): Promise<OperationResult<MarketplaceShowResult>> {
  const env = options.env ?? process.env;
  try {
    const [catalog, installed] = await Promise.all([
      loadEffectiveCatalog({
        env,
        ...(options.scope === undefined ? {} : { scope: options.scope }),
        ...(options.source === undefined ? {} : { source: options.source }),
      }),
      loadInstalled(env),
    ]);
    const candidates = catalog.entries.filter((entry) => entry.id === id);
    if (candidates.length === 0) return fail("cancelled", `No catalog entry found for id '${id}'`);
    const target = newest(candidates);

    const { context, runtime } = await resolveRuntimeCompatibility(options);
    const resolved = await validatePackage(target, context, env, {
      enforceCompatibility: false,
    });

    const record = installed.packages.find((item) => item.id === id);
    const dependencies = resolved.manifest.requires.map((dependencyId) => {
      const dependency = catalog.entries.find(
        (entry) => entry.id === dependencyId && entry.kind === target.kind,
      );
      return {
        id: dependencyId,
        kind: target.kind,
        version: dependency?.version ?? "unknown",
        available: dependency !== undefined,
      };
    });
    for (const declared of target.dependencies) {
      if (dependencies.some((item) => item.id === declared.id && item.kind === declared.kind)) continue;
      const dependency = catalog.entries.find(
        (entry) => entry.id === declared.id && entry.kind === declared.kind,
      );
      dependencies.push({
        id: declared.id,
        kind: declared.kind,
        version: declared.version ?? dependency?.version ?? "unknown",
        available: dependency !== undefined,
      });
    }

    return ok({
      entry: target,
      manifest: resolved.manifest,
      screenshots: resolved.screenshotPaths,
      installedVersion: record?.version ?? null,
      dependencies,
      compatibilityStatus: resolved.compatibilityStatus,
      shellVersion: context.shellVersion,
      shellBuild: runtime.uiBuild,
      compatibilityIssues: resolved.compatibilityIssues,
      digest: resolved.digest,
    }, `${target.kind}/${id}@${target.version}`);
  } catch (error) {
    return fail(
      error instanceof MarketplaceValidationError ? "incompatible" : "error",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Metadata-only details for the integrated GUI. Unlike showPackage(), this
 * never downloads or materializes package files: browsing stays read-only.
 */
export async function describeCatalogEntry(
  id: string,
  options: MarketplaceCommonOptions & EffectiveCatalogOptions = {},
): Promise<OperationResult<MarketplaceEntryDetails>> {
  const env = options.env ?? process.env;
  try {
    const [catalog, installed] = await Promise.all([
      loadEffectiveCatalog({
        env,
        ...(options.scope === undefined ? {} : { scope: options.scope }),
        ...(options.source === undefined ? {} : { source: options.source }),
      }),
      loadInstalled(env),
    ]);
    const candidates = catalog.entries.filter((entry) => entry.id === id);
    if (candidates.length === 0) return fail("cancelled", `No catalog entry found for id '${id}'`);
    const target = newest(candidates);

    const { context, runtime } = await resolveRuntimeCompatibility(options);
    const shellVersion = context.shellVersion;
    const uiBuild = context.uiBuild;
    const compatibilityIssues: string[] = [];
    let unknown = shellVersion === null;
    const range = parseVersionRange(target.compatibility.stremioShellRange);
    const current = shellVersion === null ? undefined : parseVersion(shellVersion);
    if (range === undefined) {
      compatibilityIssues.push(`unsupported compatibility range: ${target.compatibility.stremioShellRange}`);
    } else if (current === undefined) {
      compatibilityIssues.push("Stremio shell version is unknown");
      unknown = true;
    } else if (!satisfiesRange(current, range)) {
      compatibilityIssues.push(`requires Stremio ${target.compatibility.stremioShellRange}`);
    }
    if (target.compatibility.stremioUiBuild !== null &&
        target.compatibility.stremioUiBuild !== uiBuild) {
      compatibilityIssues.push(`requires UI build ${target.compatibility.stremioUiBuild}`);
      if (uiBuild === null) unknown = true;
    }
    const compatibilityStatus = compatibilityIssues.length === 0
      ? "compatible"
      : unknown ? "unknown" : "incompatible";

    const dependencies = target.dependencies.map((dependency) => {
      const match = catalog.entries.find(
        (entry) => entry.id === dependency.id && entry.kind === dependency.kind,
      );
      return {
        id: dependency.id,
        kind: dependency.kind,
        version: dependency.version ?? match?.version ?? "unknown",
        available: match !== undefined,
      };
    });
    const record = installed.packages.find((item) => item.id === id);
    return ok({
      entry: target,
      installedVersion: record?.version ?? null,
      dependencies,
      compatibilityStatus,
      shellVersion,
      shellBuild: runtime.uiBuild,
      shellSourceUrl: runtime.sourceUrl,
      shellDetectionMessage: runtime.message,
      compatibilityIssues,
    }, `${target.kind}/${id}@${target.version}`);
  } catch (error) {
    return fail(
      error instanceof MarketplaceValidationError ? "incompatible" : "error",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** GUI-shaped read model: catalog, provenance, source cache state and installed state. */
export async function getMarketplaceOverview(
  options: EffectiveCatalogOptions = {},
): Promise<OperationResult<MarketplaceOverview>> {
  try {
    const env = options.env ?? process.env;
    const [catalog, installed, sources, snapshots] = await Promise.all([
      loadEffectiveCatalog(options),
      loadInstalled(env),
      loadSources(env),
      loadSnapshots(env),
    ]);
    const cached = new Map(snapshots.snapshots.map((item) => [item.source, item.fetchedAt]));
    const entries = sortEntries(catalog.entries);
    return ok({
      generatedAt: new Date().toISOString(),
      sources: sources.sources.map((source) => ({
        ...source,
        cachedAt: cached.get(source.name) ?? null,
        status: cached.has(source.name) ? "cached" : "empty",
      })),
      entries,
      installed: installed.packages,
      counts: {
        local: entries.filter((entry) => entry.provenance === undefined).length,
        remote: entries.filter((entry) => entry.provenance !== undefined).length,
        themes: entries.filter((entry) => entry.kind === "theme").length,
        extensions: entries.filter((entry) => entry.kind === "extension").length,
        widgets: entries.filter((entry) =>
          entry.creationType === "widget" || entry.category?.toLowerCase() === "widget").length,
      },
    }, `${entries.length} package(s) across ${sources.sources.length} source(s)`);
  } catch (error) {
    return fail(
      error instanceof MarketplaceValidationError ? "incompatible" : "error",
      error instanceof Error ? error.message : String(error),
    );
  }
}
