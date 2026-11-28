import { randomBytes } from "node:crypto";
import { copyFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  atomicWriteJson,
  ensureDirectory,
  fail,
  hashFile,
  isDirectory,
  isFile,
  ok,
  pathExists,
  readJsonFile,
  type OperationResult,
} from "@stremiox/core";
import { checkThemeCompatibility } from "./compatibility.js";
import { resolveThemeFile, ThemeManifestError, parseThemeManifest } from "./manifest.js";
import {
  getThemeDirectory,
  getThemeManifestPath,
  getThemeStagingDirectory,
  getThemesHome,
  readThemeContext,
} from "./paths.js";
import { writeThemeContext } from "./registry.js";
import {
  MAX_THEME_CSS_BYTES,
  type InstallThemeOptions,
  type ThemeCompatibilityContext,
  type ThemeInstallResult,
  type ThemeManifest,
} from "./types.js";

interface ValidatedThemeFiles {
  files: string[];
  totalCssBytes: number;
}

async function validateThemeFiles(
  root: string,
  manifest: ThemeManifest,
): Promise<{ value?: ValidatedThemeFiles; issues: string[] }> {
  const issues: string[] = [];
  const files = [...manifest.files.css, ...manifest.files.assets];
  let totalCssBytes = 0;

  for (const relativePath of files) {
    const sourcePath = resolveThemeFile(root, relativePath);
    if (!(await isFile(sourcePath))) {
      issues.push(`missing file: ${relativePath}`);
      continue;
    }
    const expected = manifest.integrity[relativePath];
    if (expected && (await hashFile(sourcePath)) !== expected) {
      issues.push(`integrity mismatch: ${relativePath}`);
    }
    if (manifest.files.css.includes(relativePath)) {
      const info = await stat(sourcePath);
      totalCssBytes += info.size;
    }
  }

  if (totalCssBytes > MAX_THEME_CSS_BYTES) {
    issues.push(`theme CSS exceeds ${MAX_THEME_CSS_BYTES} bytes`);
  }
  return issues.length === 0
    ? { value: { files, totalCssBytes }, issues }
    : { issues };
}

export async function installTheme(
  options: InstallThemeOptions,
): Promise<OperationResult<ThemeInstallResult>> {
  const env = options.env ?? process.env;
  const source = path.resolve(options.source);
  if (!(await isDirectory(source))) {
    return fail("cancelled", `Theme source is not a directory: ${source}`);
  }

  let manifest: ThemeManifest;
  try {
    manifest = parseThemeManifest(await readJsonFile<unknown>(path.join(source, "manifest.json")));
  } catch (error) {
    const message = error instanceof ThemeManifestError || error instanceof Error
      ? error.message
      : String(error);
    return fail("incompatible", `Invalid theme manifest: ${message}`);
  }

  const storedContext: ThemeCompatibilityContext | undefined = await readThemeContext(env);
  const context: ThemeCompatibilityContext = {
    version: 1,
    shellVersion: options.compatibility?.shellVersion === undefined
      ? storedContext?.shellVersion ?? null
      : options.compatibility.shellVersion,
    uiBuild: options.compatibility?.uiBuild === undefined
      ? storedContext?.uiBuild ?? null
      : options.compatibility.uiBuild,
    updatedAt: storedContext?.updatedAt ?? new Date().toISOString(),
  };
  const compatibility = checkThemeCompatibility(manifest, context);
  if (!compatibility.compatible) {
    return fail("incompatible", compatibility.issues.join("; "));
  }

  const validation = await validateThemeFiles(source, manifest);
  if (!validation.value) {
    return fail("incompatible", validation.issues.join("; "));
  }

  const target = getThemeDirectory(manifest.id, env);
  if (await pathExists(target)) {
    return fail("cancelled", `Theme '${manifest.id}' is already installed; uninstall it first`);
  }

  const staging = path.join(
    getThemeStagingDirectory(env),
    `${manifest.id}-${Date.now()}-${randomBytes(4).toString("hex")}`,
  );
  await rm(staging, { recursive: true, force: true });

  try {
    await ensureDirectory(staging);
    await atomicWriteJson(path.join(staging, "manifest.json"), manifest);
    for (const relativePath of validation.value.files) {
      const destination = resolveThemeFile(staging, relativePath);
      await ensureDirectory(path.dirname(destination));
      await copyFile(resolveThemeFile(source, relativePath), destination);
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashFile(destination)) !== expected) {
        throw new Error(`copied file failed integrity verification: ${relativePath}`);
      }
    }

    if (await pathExists(target)) {
      throw new Error(`theme target appeared during install: ${target}`);
    }
    await ensureDirectory(getThemesHome(env));
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    return fail("error", error instanceof Error ? error.message : String(error));
  }

  if (options.compatibility) {
    const contextualized = await writeThemeContext(options.compatibility, env);
    if (contextualized.status !== "ok") {
      return fail(
        "error",
        `Theme installed at ${target}, but context update failed: ${contextualized.message}`,
      );
    }
  }

  return ok(
    {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      path: target,
    },
    `Theme '${manifest.id}' installed`,
  );
}

export async function verifyInstalledThemeFiles(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const root = getThemeDirectory(id, env);
  let manifest: ThemeManifest;
  try {
    manifest = parseThemeManifest(await readJsonFile<unknown>(getThemeManifestPath(id, env)));
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  const validation = await validateThemeFiles(root, manifest);
  return validation.issues;
}
