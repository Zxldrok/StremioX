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
import { checkThemeCompatibility } from "./compatibility.js";
import { verifyInstalledThemeFiles } from "./install.js";
import { isSafeThemeId } from "./manifest.js";
import {
  getThemeDirectory,
  getThemeTrashDirectory,
  readThemeContext,
} from "./paths.js";
import { installedThemeMap, loadInstalledThemes } from "./registry.js";
import {
  type DisableThemeOptions,
  type EnableThemeOptions,
  type ThemeManifest,
  type ThemeStateResult,
  type ThemeSummary,
  type ThemeUninstallResult,
  type UninstallThemeOptions,
} from "./types.js";

function normalizeEnabled(state: StremioXState): string[] {
  if (!Array.isArray(state.enabledThemes)) return [];
  const result: string[] = [];
  for (const id of state.enabledThemes) {
    if (typeof id !== "string" || !isSafeThemeId(id) || result.includes(id)) continue;
    result.push(id);
  }
  return result;
}

export function resolveThemeOrder(
  requestedIds: readonly string[],
  manifests: ReadonlyMap<string, ThemeManifest>,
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
      issues.push(`theme is not installed or has an invalid manifest: ${id}`);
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
  manifests: ReadonlyMap<string, ThemeManifest>,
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

export async function listThemes(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ThemeSummary[]> {
  const [state, context, entries] = await Promise.all([
    readState(env),
    readThemeContext(env),
    loadInstalledThemes(env),
  ]);
  const enabled = new Set(normalizeEnabled(state));

  return Promise.all(entries.map(async (entry) => {
    // `valid` must reflect on-disk integrity, not only a parsed manifest.
    const fileIssues = entry.manifest
      ? await verifyInstalledThemeFiles(entry.id, env)
      : [];
    const issues = [...entry.issues, ...fileIssues];
    const compatibility = entry.manifest
      ? checkThemeCompatibility(entry.manifest, context)
      : { compatible: false, issues: [] as string[] };
    return {
      id: entry.id,
      name: entry.manifest?.name ?? entry.id,
      version: entry.manifest?.version ?? null,
      enabled: enabled.has(entry.id),
      valid: entry.manifest !== undefined && issues.length === 0,
      compatible: compatibility.compatible && issues.length === 0,
      shellRange: entry.manifest?.stremioShellRange ?? null,
      uiBuild: entry.manifest?.stremioUiBuild ?? null,
      issues: [...issues, ...compatibility.issues],
    };
  }));
}

export async function enableTheme(
  id: string,
  options: EnableThemeOptions = {},
): Promise<OperationResult<ThemeStateResult>> {
  const env = options.env ?? process.env;
  if (!isSafeThemeId(id)) {
    return fail("cancelled", `Invalid theme id: ${id}`);
  }
  const [state, context, entries] = await Promise.all([
    readState(env),
    readThemeContext(env),
    loadInstalledThemes(env),
  ]);
  const manifests = installedThemeMap(entries);
  if (!manifests.has(id)) {
    return fail("cancelled", `Theme '${id}' is not installed`);
  }

  const enabled = normalizeEnabled(state);
  const resolved = resolveThemeOrder([...enabled, id], manifests);
  if (resolved.issues.length > 0) {
    return fail("incompatible", resolved.issues.join("; "));
  }

  const compatibilityIssues = resolved.order.flatMap((themeId) => {
    const manifest = manifests.get(themeId);
    return manifest ? checkThemeCompatibility(manifest, context).issues : [];
  });
  if (compatibilityIssues.length > 0) {
    return fail("incompatible", compatibilityIssues.join("; "));
  }

  const changedIds = resolved.order.filter((themeId, index) => enabled[index] !== themeId);
  if (changedIds.length === 0) {
    return ok(
      { enabledIds: resolved.order, changedIds: [] },
      `Theme '${id}' is already enabled`,
    );
  }

  const written = await writeState({ ...state, enabledThemes: resolved.order }, env);
  if (written.status !== "ok") return fail("error", written.message);
  return ok(
    { enabledIds: resolved.order, changedIds },
    `Enabled theme '${id}'`,
  );
}

export async function disableTheme(
  id: string,
  options: DisableThemeOptions = {},
): Promise<OperationResult<ThemeStateResult>> {
  const env = options.env ?? process.env;
  if (!isSafeThemeId(id)) {
    return fail("cancelled", `Invalid theme id: ${id}`);
  }
  const [state, entries] = await Promise.all([readState(env), loadInstalledThemes(env)]);
  const enabled = normalizeEnabled(state);
  if (!enabled.includes(id)) {
    return ok(
      { enabledIds: enabled, changedIds: [] },
      `Theme '${id}' is already disabled`,
    );
  }

  const manifests = installedThemeMap(entries);
  const disabled = computeDisabledIds([id], enabled, manifests);
  const next = enabled.filter((themeId) => !disabled.has(themeId));
  const changedIds = enabled.filter((themeId) => disabled.has(themeId));

  const written = await writeState({ ...state, enabledThemes: next }, env);
  if (written.status !== "ok") return fail("error", written.message);
  return ok(
    { enabledIds: next, changedIds },
    changedIds.length > 1
      ? `Disabled theme '${id}' and its dependents: ${changedIds.join(", ")}`
      : `Disabled theme '${id}'`,
  );
}

export async function uninstallTheme(
  id: string,
  options: UninstallThemeOptions = {},
): Promise<OperationResult<ThemeUninstallResult>> {
  const env = options.env ?? process.env;
  if (!isSafeThemeId(id)) {
    return fail("cancelled", `Invalid theme id: ${id}`);
  }
  const target = getThemeDirectory(id, env);
  if (!(await isDirectory(target))) {
    return fail("cancelled", `Theme '${id}' is not installed`);
  }

  const [state, entries] = await Promise.all([readState(env), loadInstalledThemes(env)]);
  const enabled = normalizeEnabled(state);
  const manifests = installedThemeMap(entries);
  const disabled = computeDisabledIds([id], enabled, manifests);
  const next = enabled.filter((themeId) => !disabled.has(themeId));
  const disabledIds = enabled.filter((themeId) => disabled.has(themeId));

  const written = await writeState({ ...state, enabledThemes: next }, env);
  if (written.status !== "ok") return fail("error", written.message);

  const recoveredAt = path.join(
    getThemeTrashDirectory(env),
    `${id}-${Date.now()}-${randomBytes(4).toString("hex")}`,
  );
  try {
    await ensureDirectory(getThemeTrashDirectory(env));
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
    `Theme '${id}' uninstalled; package kept for recovery at ${recoveredAt}`,
  );
}
