import { readdir } from "node:fs/promises";
import {
  atomicWriteJson,
  fail,
  ok,
  type OperationResult,
} from "@stremiox/core";
import { isSafeExtensionId, parseExtensionManifest, ExtensionManifestError } from "./manifest.js";
import {
  assertSafePackageDirectory,
  assertSafePackageFile,
  getExtensionContextPath,
  getExtensionDirectory,
  getExtensionsHome,
  readSafeJsonFile,
  readExtensionContext,
} from "./paths.js";
import {
  EXTENSION_SCHEMA_VERSION,
  type ExtensionCompatibilityContext,
  type ExtensionContextUpdate,
  type ExtensionManifest,
  type InstalledExtensionEntry,
} from "./types.js";

const UI_BUILD_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export async function listInstalledExtensionIds(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  try {
    const entries = await readdir(getExtensionsHome(env), { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && isSafeExtensionId(entry.name))
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  } catch {
    return [];
  }
}

export async function loadInstalledExtension(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<InstalledExtensionEntry> {
  const root = getExtensionDirectory(id, env);
  if (!isSafeExtensionId(id)) {
    return { id, root, issues: ["invalid extension id"] };
  }
  try {
    await assertSafePackageDirectory(root, `extension '${id}'`);
  } catch {
    return { id, root, issues: ["extension is not installed or is not a real directory"] };
  }
  try {
    const safe = await assertSafePackageFile(root, "manifest.json", "manifest.json");
    const raw = await readSafeJsonFile<unknown>(safe.path, "manifest.json");
    const manifest: ExtensionManifest = parseExtensionManifest(raw);
    if (manifest.id !== id) {
      return { id, root, issues: [`manifest id is '${manifest.id}', expected '${id}'`] };
    }
    return { id, root, manifest, issues: [] };
  } catch (error) {
    const message = error instanceof ExtensionManifestError || error instanceof Error
      ? error.message
      : String(error);
    return { id, root, issues: [`invalid manifest: ${message}`] };
  }
}

export async function loadInstalledExtensions(
  env: NodeJS.ProcessEnv = process.env,
): Promise<InstalledExtensionEntry[]> {
  const ids = await listInstalledExtensionIds(env);
  return Promise.all(ids.map((id) => loadInstalledExtension(id, env)));
}

export function installedExtensionMap(
  entries: readonly InstalledExtensionEntry[],
): Map<string, ExtensionManifest> {
  const result = new Map<string, ExtensionManifest>();
  for (const entry of entries) {
    if (entry.manifest) result.set(entry.id, entry.manifest);
  }
  return result;
}

export async function writeExtensionContext(
  update: ExtensionContextUpdate,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<ExtensionCompatibilityContext>> {
  const current = await readExtensionContext(env);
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

  const context: ExtensionCompatibilityContext = {
    version: EXTENSION_SCHEMA_VERSION,
    shellVersion: shellVersion === null ? null : shellVersion.trim(),
    uiBuild: uiBuild === null ? null : uiBuild.trim(),
    updatedAt: new Date().toISOString(),
  };
  try {
    await atomicWriteJson(getExtensionContextPath(env), context);
    return ok(context, "extension compatibility context updated");
  } catch (error) {
    return fail("error", error instanceof Error ? error.message : String(error));
  }
}
