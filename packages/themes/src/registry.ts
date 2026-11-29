import { readdir } from "node:fs/promises";
import {
  atomicWriteJson,
  fail,
  ok,
  type OperationResult,
} from "@stremiox/core";
import {
  assertSafePackageDirectory,
  assertSafePackageFile,
  getThemeContextPath,
  getThemeDirectory,
  getThemesHome,
  readSafeJsonFile,
  readThemeContext,
} from "./paths.js";
import { isSafeThemeId, parseThemeManifest, ThemeManifestError } from "./manifest.js";
import {
  THEME_SCHEMA_VERSION,
  type InstalledThemeEntry,
  type ThemeCompatibilityContext,
  type ThemeContextUpdate,
  type ThemeManifest,
} from "./types.js";

const UI_BUILD_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export async function listInstalledThemeIds(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  try {
    const entries = await readdir(getThemesHome(env), { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && isSafeThemeId(entry.name))
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  } catch {
    return [];
  }
}

export async function loadInstalledTheme(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<InstalledThemeEntry> {
  const root = getThemeDirectory(id, env);
  if (!isSafeThemeId(id)) {
    return { id, root, issues: ["invalid theme id"] };
  }
  try {
    await assertSafePackageDirectory(root, `theme '${id}'`);
  } catch {
    return { id, root, issues: ["theme is not installed or is not a real directory"] };
  }
  try {
    const safe = await assertSafePackageFile(root, "manifest.json", "manifest.json");
    const raw = await readSafeJsonFile<unknown>(safe.path, "manifest.json");
    const manifest: ThemeManifest = parseThemeManifest(raw);
    if (manifest.id !== id) {
      return { id, root, issues: [`manifest id is '${manifest.id}', expected '${id}'`] };
    }
    return { id, root, manifest, issues: [] };
  } catch (error) {
    const message = error instanceof ThemeManifestError || error instanceof Error
      ? error.message
      : String(error);
    return { id, root, issues: [`invalid manifest: ${message}`] };
  }
}

export async function loadInstalledThemes(
  env: NodeJS.ProcessEnv = process.env,
): Promise<InstalledThemeEntry[]> {
  const ids = await listInstalledThemeIds(env);
  return Promise.all(ids.map((id) => loadInstalledTheme(id, env)));
}

export function installedThemeMap(
  entries: readonly InstalledThemeEntry[],
): Map<string, ThemeManifest> {
  const result = new Map<string, ThemeManifest>();
  for (const entry of entries) {
    if (entry.manifest) result.set(entry.id, entry.manifest);
  }
  return result;
}

export async function writeThemeContext(
  update: ThemeContextUpdate,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<ThemeCompatibilityContext>> {
  const current = await readThemeContext(env);
  const shellVersion = update.shellVersion === undefined
    ? current?.shellVersion ?? null
    : update.shellVersion;
  const uiBuild = update.uiBuild === undefined ? current?.uiBuild ?? null : update.uiBuild;

  if (shellVersion !== null && !/^\d+\.\d+\.\d+$/.test(shellVersion.trim())) {
    return fail("incompatible", `Invalid Stremio shell version: ${shellVersion}`);
  }
  if (uiBuild !== null && !UI_BUILD_PATTERN.test(uiBuild.trim())) {
    return fail("incompatible", `Invalid UI build: ${uiBuild}`);
  }

  const context: ThemeCompatibilityContext = {
    version: THEME_SCHEMA_VERSION,
    shellVersion: shellVersion === null ? null : shellVersion.trim(),
    uiBuild: uiBuild === null ? null : uiBuild.trim(),
    updatedAt: new Date().toISOString(),
  };
  try {
    await atomicWriteJson(getThemeContextPath(env), context);
    return ok(context, "theme compatibility context updated");
  } catch (error) {
    return fail("error", error instanceof Error ? error.message : String(error));
  }
}
