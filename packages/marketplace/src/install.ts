import {
  compareVersions,
  fail,
  hashText,
  ok,
  parseVersion,
  type OperationResult,
} from "@stremiox/core";
import { installExtension, uninstallExtension, type ExtensionInstallResult } from "@stremiox/extensions";
import { installTheme, uninstallTheme, type ThemeInstallResult } from "@stremiox/themes";
import { buildInstallPlan } from "./dependencies.js";
import { loadEffectiveCatalog } from "./catalog.js";
import { MarketplaceValidationError } from "./errors.js";
import { preparePackageFiles } from "./remote.js";
import { appendAudit, createAuditEntry, resolveCompatibilityContext, writeInstalled } from "./state.js";
import {
  type AuditAction,
  type InstalledPackageRecord,
  type InstalledRegistry,
  type InstallOptions,
  type MarketplaceContext,
  type MarketplaceInstallResult,
  type ResolvedPackage,
} from "./types.js";
import { entryDigest, loadInstalled } from "./validation.js";

type PackageInstallResult = ThemeInstallResult | ExtensionInstallResult;

function asValidationFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function failureStatus(error: unknown): "incompatible" | "error" {
  return error instanceof MarketplaceValidationError ? "incompatible" : "error";
}

export async function recordRejection(
  action: AuditAction,
  options: { env?: NodeJS.ProcessEnv; source?: string },
  fields: {
    id: string;
    kind?: "theme" | "extension";
    digest: string;
    reason: string;
    fromVersion?: string | null;
    toVersion?: string | null;
  },
): Promise<void> {
  const env = options.env ?? process.env;
  await appendAudit(createAuditEntry({
    action,
    source: options.source ?? "local",
    digest: fields.digest,
    decision: "rejected",
    id: fields.id,
    kind: fields.kind ?? null,
    fromVersion: fields.fromVersion ?? null,
    toVersion: fields.toVersion ?? null,
    reason: fields.reason,
  }), env).catch(() => undefined);
}

async function callInstaller(
  resolved: ResolvedPackage,
  options: InstallOptions,
  context: MarketplaceContext,
): Promise<OperationResult<PackageInstallResult>> {
  const env = options.env ?? process.env;
  const compatibility = {
    shellVersion: context.shellVersion,
    uiBuild: context.uiBuild,
  };
  return resolved.entry.kind === "theme"
    ? installTheme({ source: resolved.root, env, compatibility })
    : installExtension({ source: resolved.root, env, compatibility });
}

async function callUninstaller(
  record: InstalledPackageRecord,
  env: NodeJS.ProcessEnv,
): Promise<OperationResult<{ recoveredAt: string }>> {
  return record.kind === "theme"
    ? uninstallTheme(record.id, { env })
    : uninstallExtension(record.id, { env });
}

function recordFor(
  resolved: ResolvedPackage,
  options: InstallOptions,
): InstalledPackageRecord {
  return {
    id: resolved.entry.id,
    kind: resolved.entry.kind,
    version: resolved.entry.version,
    source: options.source ?? "local",
    digest: resolved.digest,
    packagePath: resolved.root,
    installedAt: new Date().toISOString(),
    ...(resolved.entry.provenance === undefined ? {} : { origin: resolved.entry.provenance }),
    ...(resolved.entry.files === undefined ? {} : { files: resolved.entry.files }),
  };
}

interface PerformResult {
  order: MarketplaceInstallResult["order"];
  skipped: string[];
  installed: InstalledRegistry;
}

/** Installs a validated plan in dependency order and rolls back partial installs on failure. */
export async function performInstall(
  plans: readonly ResolvedPackage[],
  options: InstallOptions,
  context: MarketplaceContext,
  initialInstalled: InstalledRegistry,
): Promise<OperationResult<PerformResult>> {
  const env = options.env ?? process.env;
  let installed = initialInstalled;
  const order: PerformResult["order"] = [];
  const skipped: string[] = [];
  const installedInRun: InstalledPackageRecord[] = [];

  for (const resolved of plans) {
    const { id, kind, version } = resolved.entry;
    const existing = installed.packages.find(
      (item) => item.id === id && item.kind === kind,
    );
    if (existing?.version === version) {
      skipped.push(`${kind}/${id}@${version}`);
      continue;
    }
    if (existing) {
      return fail(
        "incompatible",
        `${kind}/${id} is installed at ${existing.version}; use 'marketplace update' instead`,
      );
    }

    const result = await callInstaller(resolved, options, context);
    if (result.status !== "ok") {
      const rollbackIssues: string[] = [];
      for (const record of [...installedInRun].reverse()) {
        const rollback = await callUninstaller(record, env);
        if (rollback.status !== "ok") rollbackIssues.push(rollback.message);
      }
      if (rollbackIssues.length > 0) {
        return fail(
          "error",
          `${result.message}; rollback failed: ${rollbackIssues.join("; ")}`,
        );
      }
      return fail(result.status, `${result.message}; partially installed packages were rolled back`);
    }

    const record = recordFor(resolved, options);
    installed = { ...installed, packages: [...installed.packages, record] };
    installedInRun.push(record);
    try {
      await writeInstalled(installed, env);
    } catch (error) {
      return fail("error", `package installed but marketplace state write failed: ${asValidationFailure(error)}`);
    }
    order.push({ id, kind, version, path: result.data?.path ?? resolved.root });
  }

  return ok({ order, skipped, installed });
}

/** Installs a catalog package (and its declared dependencies) into existing theme/extension state. */
export async function installFromCatalog(
  id: string,
  options: InstallOptions = {},
): Promise<OperationResult<MarketplaceInstallResult>> {
  const env = options.env ?? process.env;
  const source = options.source ?? "local";
  const fallbackDigest = await hashText(`install/${id}`);

  try {
    if (options.confirmed !== true) {
      await recordRejection("install", { env, source }, {
        id,
        digest: fallbackDigest,
        reason: "install requires --confirm",
      });
      return fail("cancelled", "Marketplace install requires --confirm");
    }

    const catalog = await loadEffectiveCatalog({
      env,
      ...(source === "local" ? { scope: "local" as const } : { source }),
    });
    const allCandidates = catalog.entries.filter((entry) => entry.id === id);
    if (allCandidates.length === 0) {
      await recordRejection("install", { env, source }, {
        id,
        digest: fallbackDigest,
        reason: "unknown catalog id",
      });
      return fail("cancelled", `No catalog entry found for id '${id}'`);
    }
    const sourced = source === "local"
      ? allCandidates
      : allCandidates.filter((entry) => entry.provenance?.source === source);
    const candidates = sourced.length > 0 ? sourced : allCandidates;

    let target = candidates[0] as (typeof candidates)[number];
    if (options.version !== undefined) {
      if (!parseVersion(options.version)) {
        return fail("incompatible", `Invalid version: ${options.version}`);
      }
      const requested = candidates.find((entry) => entry.version === options.version);
      if (!requested) {
        await recordRejection("install", { env, source }, {
          id,
          kind: target.kind,
          digest: fallbackDigest,
          reason: `version ${options.version} is not available in the selected catalog`,
        });
        return fail("cancelled", `Version ${options.version} is not available for '${id}'`);
      }
      target = requested;
    } else {
      target = candidates.reduce((best, entry) => {
        const left = parseVersion(entry.version);
        const right = parseVersion(best.version);
        return left && right && compareVersions(left, right) > 0 ? entry : best;
      }, target);
    }

    const digest = await entryDigest(target);
    const installed = await loadInstalled(env);
    const existing = installed.packages.find(
      (record) => record.id === id && record.kind === target.kind,
    );
    if (existing?.version === target.version) {
      await appendAudit(createAuditEntry({
        action: "install",
        source,
        digest,
        decision: "noop",
        id,
        kind: target.kind,
        toVersion: target.version,
        reason: "already installed",
      }), env);
      return ok({
        id,
        kind: target.kind,
        version: target.version,
        source,
        digest,
        order: [],
        skipped: [`${target.kind}/${id}@${target.version}`],
      }, `${id}@${target.version} is already installed`);
    }
    if (existing) {
      await recordRejection("install", { env, source }, {
        id,
        kind: target.kind,
        digest,
        reason: `already installed at ${existing.version}; use update`,
      });
      return fail("incompatible", `${id} is installed at ${existing.version}; use 'marketplace update'`);
    }

    const context = await resolveCompatibilityContext(options, true);
    await preparePackageFiles(catalog, target, { ...options, env });
    const plan = await buildInstallPlan(catalog, target, context, installed, env);
    const performed = await performInstall(plan.plans, options, context, installed);
    if (performed.status !== "ok") {
      await recordRejection("install", { env, source }, {
        id,
        kind: target.kind,
        digest,
        reason: performed.message,
      });
      return fail(performed.status, performed.message);
    }

    await appendAudit(createAuditEntry({
      action: "install",
      source,
      digest,
      decision: "accepted",
      id,
      kind: target.kind,
      toVersion: target.version,
      reason: "integrity and compatibility verified",
    }), env);

    const data = performed.data as PerformResult;
    return ok({
      id,
      kind: target.kind,
      version: target.version,
      source,
      digest,
      order: data.order,
      skipped: data.skipped,
    }, `Installed ${id}@${target.version}`);
  } catch (error) {
    const message = asValidationFailure(error);
    await recordRejection("install", { env, source }, {
      id,
      digest: fallbackDigest,
      reason: message,
    });
    return fail(failureStatus(error), message);
  }
}
