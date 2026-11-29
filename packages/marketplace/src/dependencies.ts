import { compareVersions, parseVersion } from "@stremiox/core";
import { MarketplaceValidationError } from "./errors.js";
import type {
  InstalledRegistry,
  LocalCatalog,
  MarketplaceContext,
  MarketplaceDependency,
  MarketplaceEntry,
  ResolvedPackage,
} from "./types.js";
import { validatePackage } from "./validation.js";

function keyOf(kind: string, id: string): string {
  return `${kind}/${id}`;
}

function references(resolved: ResolvedPackage): MarketplaceDependency[] {
  const fromManifest = resolved.manifest.requires.map((id) => ({
    id,
    kind: resolved.entry.kind,
    version: null,
  }));
  return [...resolved.entry.dependencies, ...fromManifest];
}

function isSatisfied(dependency: MarketplaceDependency, installed: InstalledRegistry): boolean {
  const record = installed.packages.find(
    (item) => item.id === dependency.id && item.kind === dependency.kind,
  );
  if (!record) return false;
  if (dependency.version === null) return true;
  return record.version === dependency.version;
}

export interface InstallPlan {
  plans: ResolvedPackage[];
  issues: string[];
}

/** Validates a target and its declared dependencies, returning dependency-first install order. */
export async function buildInstallPlan(
  catalog: LocalCatalog,
  target: MarketplaceEntry,
  context: MarketplaceContext,
  installed: InstalledRegistry,
  env: NodeJS.ProcessEnv = process.env,
): Promise<InstallPlan> {
  const resolvedCache = new Map<string, ResolvedPackage>();
  const plans: ResolvedPackage[] = [];
  const issues: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  async function resolve(entry: MarketplaceEntry): Promise<ResolvedPackage | undefined> {
    const key = keyOf(entry.kind, entry.id);
    const cached = resolvedCache.get(key);
    if (cached) {
      if (cached.entry.version !== entry.version) {
        issues.push(`conflicting versions requested for ${key}`);
      }
      return cached;
    }
    try {
      const resolved = await validatePackage(entry, context, env);
      resolvedCache.set(key, resolved);
      return resolved;
    } catch (error) {
      issues.push(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  }

  async function visit(entry: MarketplaceEntry, trail: readonly string[]): Promise<void> {
    const key = keyOf(entry.kind, entry.id);
    if (visited.has(key)) return;
    if (visiting.has(key)) {
      issues.push(`dependency cycle: ${[...trail, key].join(" -> ")}`);
      return;
    }
    visiting.add(key);

    const resolved = await resolve(entry);
    if (!resolved) {
      visiting.delete(key);
      return;
    }
    for (const dependency of references(resolved)) {
      if (isSatisfied(dependency, installed)) continue;
      if (dependency.id === entry.id && dependency.kind === entry.kind) {
        issues.push(`${key} cannot depend on itself`);
        continue;
      }
      const candidates = catalog.entries.filter(
        (candidate) => candidate.id === dependency.id && candidate.kind === dependency.kind,
      );
      const matching = candidates.find((candidate) =>
        dependency.version === null ? true : candidate.version === dependency.version,
      );
      if (!matching) {
        issues.push(
          dependency.version === null
            ? `missing dependency ${keyOf(dependency.kind, dependency.id)}`
            : `missing dependency ${keyOf(dependency.kind, dependency.id)}@${dependency.version}`,
        );
        continue;
      }
      if (dependency.version === null && candidates.length > 1) {
        const newest = candidates.reduce((best, candidate) => {
          const left = parseVersion(candidate.version);
          const right = parseVersion(best.version);
          return left && right && compareVersions(left, right) > 0 ? candidate : best;
        }, candidates[0] as MarketplaceEntry);
        await visit(newest, [...trail, key]);
      } else {
        await visit(matching, [...trail, key]);
      }
    }
    visiting.delete(key);
    visited.add(key);
    plans.push(resolved);
  }

  await visit(target, []);
  if (issues.length > 0 || plans.length === 0) {
    throw new MarketplaceValidationError(issues.join("; ") || "install plan is empty");
  }
  return { plans, issues };
}
