import {
  compareVersions,
  fail,
  hashText,
  ok,
  parseVersion,
  type OperationResult,
} from "@stremiox/core";
import { installExtension, uninstallExtension } from "@stremiox/extensions";
import { installTheme, uninstallTheme } from "@stremiox/themes";
import { loadEffectiveCatalog } from "./catalog.js";
import { buildInstallPlan } from "./dependencies.js";
import { failureStatus, performInstall, recordRejection } from "./install.js";
import { preparePackageFiles } from "./remote.js";
import { appendAudit, createAuditEntry, resolveCompatibilityContext, writeInstalled } from "./state.js";
import {
  type MarketplaceContext,
  type MarketplaceUpdateInfo,
  type MarketplaceUpdateResult,
  type UpdateOptions,
} from "./types.js";
import { entryDigest, loadInstalled } from "./validation.js";

function asMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Read-only version comparison; --check never writes state or the audit log. */
export async function checkForUpdate(
  id: string,
  options: UpdateOptions = {},
): Promise<OperationResult<MarketplaceUpdateInfo>> {
  const env = options.env ?? process.env;
  try {
    const [installed, catalog] = await Promise.all([
      loadInstalled(env),
      loadEffectiveCatalog({
        env,
        ...(options.source === undefined || options.source === "local"
          ? { scope: "local" as const }
          : { source: options.source }),
      }),
    ]);
    const record = installed.packages.find((item) => item.id === id);
    if (!record) return fail("cancelled", `${id} is not installed`);

    const allCandidates = catalog.entries.filter(
      (entry) => entry.id === id && entry.kind === record.kind,
    );
    if (allCandidates.length === 0) {
      return fail("cancelled", `No catalog entry found for installed ${record.kind} '${id}'`);
    }
    const sourced = options.source === undefined || options.source === "local"
      ? allCandidates
      : allCandidates.filter((entry) => entry.provenance?.source === options.source);
    const candidates = sourced.length > 0 ? sourced : allCandidates;
    let target = candidates[0] as (typeof candidates)[number];
    if (options.version !== undefined) {
      if (!parseVersion(options.version)) return fail("incompatible", `Invalid version: ${options.version}`);
      const requested = candidates.find((entry) => entry.version === options.version);
      if (!requested) return fail("cancelled", `Version ${options.version} is not in the local catalog`);
      target = requested;
    } else {
      target = candidates.reduce((best, entry) => {
        const left = parseVersion(entry.version);
        const right = parseVersion(best.version);
        return left && right && compareVersions(left, right) > 0 ? entry : best;
      }, target);
    }

    const newVersion = parseVersion(target.version);
    const oldVersion = parseVersion(record.version);
    if (!newVersion || !oldVersion) {
      return fail("incompatible", "installed or catalog version is not a stable semantic version");
    }
    return ok({
      id,
      kind: record.kind,
      currentVersion: record.version,
      availableVersion: target.version,
      updateAvailable: compareVersions(newVersion, oldVersion) > 0,
      source: options.source ?? "local",
      digest: await entryDigest(target),
    }, compareVersions(newVersion, oldVersion) > 0
      ? `Update available for ${id}: ${record.version} -> ${target.version}`
      : `${id}@${record.version} is up to date`);
  } catch (error) {
    return fail(failureStatus(error), asMessage(error));
  }
}

async function uninstallCurrent(
  id: string,
  env: NodeJS.ProcessEnv,
): Promise<OperationResult<{ recoveredAt: string }>> {
  const registry = await loadInstalled(env);
  const record = registry.packages.find((item) => item.id === id);
  if (!record) return fail("cancelled", `${id} is not installed`);
  return record.kind === "theme"
    ? uninstallTheme(id, { env })
    : uninstallExtension(id, { env });
}

async function restorePrevious(
  kind: "theme" | "extension",
  recoveredAt: string,
  context: MarketplaceContext,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  const compatibility = { shellVersion: context.shellVersion, uiBuild: context.uiBuild };
  const result: OperationResult<{ path: string }> = kind === "theme"
    ? await installTheme({ source: recoveredAt, env, compatibility })
    : await installExtension({ source: recoveredAt, env, compatibility });
  if (result.status !== "ok") return result.message;
  return result.data?.path ?? null;
}

/** Verifies, installs and swaps a newer catalog version; old package is kept in .trash. */
export async function updateFromCatalog(
  id: string,
  options: UpdateOptions = {},
): Promise<OperationResult<MarketplaceUpdateResult>> {
  const env = options.env ?? process.env;
  const source = options.source ?? "local";
  const fallbackDigest = await hashText(`update/${id}`);

  if (options.checkOnly === true) {
    const checked = await checkForUpdate(id, options);
    if (checked.status !== "ok") return fail(checked.status, checked.message);
    const info = checked.data as MarketplaceUpdateInfo;
    return ok({
      ...info,
      applied: false,
      checkOnly: true,
      rolledBack: false,
      recoveredAt: null,
    }, checked.message);
  }

  try {
    if (options.confirmed !== true) {
      await recordRejection("update", { env, source }, {
        id,
        digest: fallbackDigest,
        reason: "update requires --confirm",
      });
      return fail("cancelled", "Marketplace update requires --confirm");
    }

    const checked = await checkForUpdate(id, options);
    if (checked.status !== "ok") {
      await recordRejection("update", { env, source }, {
        id,
        digest: fallbackDigest,
        reason: checked.message,
      });
      return fail(checked.status, checked.message);
    }
    const info = checked.data as MarketplaceUpdateInfo;
    const digest = info.digest;
    if (!info.updateAvailable) {
      await appendAudit(createAuditEntry({
        action: "update",
        source,
        digest,
        decision: "noop",
        id,
        kind: info.kind,
        fromVersion: info.currentVersion,
        toVersion: info.availableVersion,
        reason: "already up to date",
      }), env);
      return ok({
        ...info,
        applied: false,
        checkOnly: false,
        rolledBack: false,
        recoveredAt: null,
      }, `${id} is already up to date`);
    }

    const [catalog, installed, context] = await Promise.all([
      loadEffectiveCatalog({
        env,
        ...(source === "local" ? { scope: "local" as const } : { source }),
      }),
      loadInstalled(env),
      resolveCompatibilityContext(options, true),
    ]);
    const targets = catalog.entries.filter(
      (entry) =>
        entry.id === id &&
        entry.kind === info.kind &&
        entry.version === info.availableVersion,
    );
    const target = targets.find((entry) =>
      source === "local"
        ? entry.provenance === undefined
        : entry.provenance?.source === source,
    ) ?? targets[0];
    if (!target) {
      await recordRejection("update", { env, source }, {
        id,
        kind: info.kind,
        digest,
        reason: "target version is missing from the catalog",
      });
      return fail("cancelled", `Catalog entry ${id}@${info.availableVersion} is missing`);
    }

    // Materialize and verify signed remote bytes, then validate before touching installed state.
    await preparePackageFiles(catalog, target, { ...options, env });
    const plan = await buildInstallPlan(catalog, target, context, installed, env);
    const originalInstalled = installed;
    const removed = await uninstallCurrent(id, env);
    if (removed.status !== "ok") {
      await recordRejection("update", { env, source }, {
        id,
        kind: info.kind,
        digest,
        reason: removed.message,
        fromVersion: info.currentVersion,
        toVersion: info.availableVersion,
      });
      return fail(removed.status, removed.message);
    }

    const afterRemoval = {
      ...originalInstalled,
      packages: originalInstalled.packages.filter((item) => item.id !== id),
    };
    try {
      await writeInstalled(afterRemoval, env);
    } catch (error) {
      await restorePrevious(
        info.kind,
        removed.data?.recoveredAt ?? "",
        context,
        env,
      );
      return fail("error", `could not update marketplace state: ${asMessage(error)}`);
    }

    const performed = await performInstall(plan.plans, options, context, afterRemoval);
    if (performed.status !== "ok") {
      const rollbackPath = await restorePrevious(
        info.kind,
        removed.data?.recoveredAt ?? "",
        context,
        env,
      );
      await writeInstalled(originalInstalled, env).catch(() => undefined);
      await appendAudit(createAuditEntry({
        action: "update",
        source,
        digest,
        decision: "rolled-back",
        id,
        kind: info.kind,
        fromVersion: info.currentVersion,
        toVersion: info.availableVersion,
        reason: `${performed.message}; rollback ${rollbackPath === null ? "failed" : "succeeded"}`,
      }), env).catch(() => undefined);
      return fail(
        "error",
        `Update failed; rolled back to ${info.currentVersion}${rollbackPath === null ? " FAILED" : ""}: ${performed.message}`,
      );
    }

    const result = performed.data as { order: unknown[] };
    await appendAudit(createAuditEntry({
      action: "update",
      source,
      digest,
      decision: "accepted",
      id,
      kind: info.kind,
      fromVersion: info.currentVersion,
      toVersion: info.availableVersion,
      reason: "new version installed; old version retained in recovery",
    }), env);
    return ok({
      ...info,
      applied: true,
      checkOnly: false,
      rolledBack: false,
      recoveredAt: removed.data?.recoveredAt ?? null,
      digest,
    }, `Updated ${id}: ${info.currentVersion} -> ${info.availableVersion} (${result.order.length} packages installed)`);
  } catch (error) {
    const message = asMessage(error);
    await recordRejection("update", { env, source }, {
      id,
      digest: fallbackDigest,
      reason: message,
    });
    return fail(failureStatus(error), message);
  }
}
