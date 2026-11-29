import { randomBytes } from "node:crypto";
import { rename } from "node:fs/promises";
import path from "node:path";
import {
  ensureDirectory,
  fail,
  isDirectory,
  ok,
  readState,
  writeState,
  type OperationResult,
  type StremioXState,
} from "@stremiox/core";
import { checkExtensionCompatibility } from "./compatibility.js";
import { verifyInstalledExtensionFiles } from "./install.js";
import { isSafeExtensionId } from "./manifest.js";
import {
  getExtensionDirectory,
  getExtensionTrashDirectory,
  readExtensionContext,
} from "./paths.js";
import { installedExtensionMap, loadInstalledExtensions } from "./registry.js";
import {
  type DisableExtensionOptions,
  type EnableExtensionOptions,
  type ExtensionManifest,
  type ExtensionStateResult,
  type ExtensionSummary,
  type ExtensionUninstallResult,
  type UninstallExtensionOptions,
} from "./types.js";

function normalizeEnabled(state: StremioXState): string[] {
  if (!Array.isArray(state.enabledExtensions)) return [];
  const result: string[] = [];
  for (const id of state.enabledExtensions) {
    if (typeof id !== "string" || !isSafeExtensionId(id) || result.includes(id)) continue;
    result.push(id);
  }
  return result;
}

export function resolveExtensionOrder(
  requestedIds: readonly string[],
  manifests: ReadonlyMap<string, ExtensionManifest>,
): { order: string[]; issues: string[] } {
  const order: string[] = [];
  const visited = new Map<string, "visiting" | "done" | "failed">();
  const issues: string[] = [];

  function visit(id: string, trail: readonly string[]): boolean {
    const status = visited.get(id);
    if (status === "done") return true;
    if (status === "failed") return false;
    if (status === "visiting") {
      issues.push(`dependency cycle: ${[...trail, id].join(" -> ")}`);
      return false;
    }
    const manifest = manifests.get(id);
    if (!manifest) {
      issues.push(`extension is not installed or has an invalid manifest: ${id}`);
      visited.set(id, "failed");
      return false;
    }
    visited.set(id, "visiting");
    let resolved = true;
    for (const dependency of manifest.requires) {
      if (!visit(dependency, [...trail, id])) resolved = false;
    }
    if (!resolved) {
      visited.set(id, "failed");
      return false;
    }
    visited.set(id, "done");
    order.push(id);
    return true;
  }

  for (const id of requestedIds) visit(id, []);
  return { order, issues };
}

function computeDisabledIds(
  requestedIds: readonly string[],
  enabledIds: readonly string[],
  manifests: ReadonlyMap<string, ExtensionManifest>,
): Set<string> {
  const disabled = new Set(requestedIds.filter((id) => enabledIds.includes(id)));
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of enabledIds) {
      if (disabled.has(id)) continue;
      const manifest = manifests.get(id);
      if (!manifest) continue;
      if (manifest.requires.some((dependency) => disabled.has(dependency))) {
        disabled.add(id);
        changed = true;
      }
    }
  }
  return disabled;
}

export async function listExtensions(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExtensionSummary[]> {
  const [state, context, entries] = await Promise.all([
    readState(env),
    readExtensionContext(env),
    loadInstalledExtensions(env),
  ]);
  const enabled = new Set(normalizeEnabled(state));

  return Promise.all(entries.map(async (entry) => {
    // `valid` must reflect on-disk integrity, not only a parsed manifest.
    const fileIssues = entry.manifest
      ? await verifyInstalledExtensionFiles(entry.id, env)
      : [];
    const issues = [...entry.issues, ...fileIssues];
    const compatibility = entry.manifest
      ? checkExtensionCompatibility(entry.manifest, context)
      : { compatible: false, issues: [] as string[] };
    return {
      id: entry.id,
      name: entry.manifest?.name ?? entry.id,
      version: entry.manifest?.version ?? null,
      enabled: enabled.has(entry.id),
      valid: entry.manifest !== undefined && issues.length === 0,
      compatible: compatibility.compatible && issues.length === 0,
      permissions: entry.manifest?.permissions ?? [],
      shellRange: entry.manifest?.stremioShellRange ?? null,
      uiBuild: entry.manifest?.stremioUiBuild ?? null,
      issues: [...issues, ...compatibility.issues],
    };
  }));
}

export async function enableExtension(
  id: string,
  options: EnableExtensionOptions = {},
): Promise<OperationResult<ExtensionStateResult>> {
  const env = options.env ?? process.env;
  if (!isSafeExtensionId(id)) return fail("cancelled", `Invalid extension id: ${id}`);

  const [state, context, entries] = await Promise.all([
    readState(env),
    readExtensionContext(env),
    loadInstalledExtensions(env),
  ]);
  const manifests = installedExtensionMap(entries);
  if (!manifests.has(id)) {
    return fail("cancelled", `Extension '${id}' is not installed`);
  }

  const enabled = normalizeEnabled(state);
  const resolved = resolveExtensionOrder([...enabled, id], manifests);
  if (resolved.issues.length > 0) {
    return fail("incompatible", resolved.issues.join("; "));
  }

  const compatibilityIssues = resolved.order.flatMap((extensionId) => {
    const manifest = manifests.get(extensionId);
    return manifest ? checkExtensionCompatibility(manifest, context).issues : [];
  });
  if (compatibilityIssues.length > 0) {
    return fail("incompatible", compatibilityIssues.join("; "));
  }

  const changedIds = resolved.order.filter((extensionId, index) => enabled[index] !== extensionId);
  if (changedIds.length === 0) {
    return ok(
      { enabledIds: resolved.order, changedIds: [] },
      `Extension '${id}' is already enabled`,
    );
  }

  const written = await writeState({ ...state, enabledExtensions: resolved.order }, env);
  if (written.status !== "ok") return fail("error", written.message);
  return ok({ enabledIds: resolved.order, changedIds }, `Enabled extension '${id}'`);
}

export async function disableExtension(
  id: string,
  options: DisableExtensionOptions = {},
): Promise<OperationResult<ExtensionStateResult>> {
  const env = options.env ?? process.env;
  if (!isSafeExtensionId(id)) return fail("cancelled", `Invalid extension id: ${id}`);

  const [state, entries] = await Promise.all([readState(env), loadInstalledExtensions(env)]);
  const enabled = normalizeEnabled(state);
  if (!enabled.includes(id)) {
    return ok(
      { enabledIds: enabled, changedIds: [] },
      `Extension '${id}' is already disabled`,
    );
  }

  const manifests = installedExtensionMap(entries);
  const disabled = computeDisabledIds([id], enabled, manifests);
  const next = enabled.filter((extensionId) => !disabled.has(extensionId));
  const changedIds = enabled.filter((extensionId) => disabled.has(extensionId));

  const written = await writeState({ ...state, enabledExtensions: next }, env);
  if (written.status !== "ok") return fail("error", written.message);
  return ok(
    { enabledIds: next, changedIds },
    changedIds.length > 1
      ? `Disabled extension '${id}' and its dependents: ${changedIds.join(", ")}`
      : `Disabled extension '${id}'`,
  );
}

export async function uninstallExtension(
  id: string,
  options: UninstallExtensionOptions = {},
): Promise<OperationResult<ExtensionUninstallResult>> {
  const env = options.env ?? process.env;
  if (!isSafeExtensionId(id)) return fail("cancelled", `Invalid extension id: ${id}`);

  const target = getExtensionDirectory(id, env);
  if (!(await isDirectory(target))) {
    return fail("cancelled", `Extension '${id}' is not installed`);
  }

  const [state, entries] = await Promise.all([readState(env), loadInstalledExtensions(env)]);
  const enabled = normalizeEnabled(state);
  const manifests = installedExtensionMap(entries);
  const disabled = computeDisabledIds([id], enabled, manifests);
  const next = enabled.filter((extensionId) => !disabled.has(extensionId));
  const disabledIds = enabled.filter((extensionId) => disabled.has(extensionId));

  const written = await writeState({ ...state, enabledExtensions: next }, env);
  if (written.status !== "ok") return fail("error", written.message);

  const recoveredAt = path.join(
    getExtensionTrashDirectory(env),
    `${id}-${Date.now()}-${randomBytes(4).toString("hex")}`,
  );
  try {
    await ensureDirectory(getExtensionTrashDirectory(env));
    await rename(target, recoveredAt);
  } catch (error) {
    const rollback = await writeState(state, env);
    const reason = error instanceof Error ? error.message : String(error);
    return fail(
      "error",
      rollback.status === "ok"
        ? `Uninstall failed and state was restored: ${reason}`
        : `Uninstall failed; state rollback also failed: ${reason}; ${rollback.message}`,
    );
  }

  return ok(
    { id, disabledIds, recoveredAt },
    `Extension '${id}' uninstalled; package kept for recovery at ${recoveredAt}`,
  );
}
