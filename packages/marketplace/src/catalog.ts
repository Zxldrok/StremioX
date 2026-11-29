import { compareVersions, fail, ok, parseVersion, type OperationResult } from "@stremiox/core";
import { MarketplaceValidationError } from "./errors.js";
import {
  type BrowseOptions,
  type MarketplaceEntry,
  type MarketplaceShowResult,
  type MarketplaceCommonOptions,
} from "./types.js";
import { loadCatalog, loadInstalled, validatePackage } from "./validation.js";

function newest(candidates: readonly MarketplaceEntry[]): MarketplaceEntry {
  return candidates.reduce((best, entry) => {
    const left = parseVersion(entry.version);
    const right = parseVersion(best.version);
    return left && right && compareVersions(left, right) > 0 ? entry : best;
  }, candidates[0] as MarketplaceEntry);
}

/** Read-only catalog browsing with optional kind filtering. */
export async function browseCatalog(
  options: BrowseOptions = {},
): Promise<OperationResult<MarketplaceEntry[]>> {
  try {
    const catalog = await loadCatalog(options.env ?? process.env);
    const entries = catalog.entries
      .filter((entry) => options.kind === undefined || entry.kind === options.kind)
      .sort((left, right) =>
        left.kind.localeCompare(right.kind) ||
        left.id.localeCompare(right.id) ||
        (() => {
          const leftVersion = parseVersion(left.version);
          const rightVersion = parseVersion(right.version);
          return leftVersion && rightVersion
            ? compareVersions(rightVersion, leftVersion)
            : right.version.localeCompare(left.version);
        })(),
      );
    return ok(entries, `${entries.length} catalog package(s)`);
  } catch (error) {
    return fail(
      error instanceof MarketplaceValidationError ? "incompatible" : "error",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** Full metadata for one catalog entry; screenshots are resolved to local files only. */
export async function showPackage(
  id: string,
  options: MarketplaceCommonOptions = {},
): Promise<OperationResult<MarketplaceShowResult>> {
  const env = options.env ?? process.env;
  try {
    const [catalog, installed] = await Promise.all([loadCatalog(env), loadInstalled(env)]);
    const candidates = catalog.entries.filter((entry) => entry.id === id);
    if (candidates.length === 0) return fail("cancelled", `No catalog entry found for id '${id}'`);
    const target = newest(candidates);

    const context = {
      ...installed.context,
      shellVersion: options.compatibility?.shellVersion !== undefined
        ? options.compatibility.shellVersion
        : installed.context.shellVersion,
      uiBuild: options.compatibility?.uiBuild !== undefined
        ? options.compatibility.uiBuild
        : installed.context.uiBuild,
    };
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
