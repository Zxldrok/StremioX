import { randomBytes } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import {
  atomicWriteJson,
  ensureDirectory,
  fail,
  ok,
  pathExists,
  type OperationResult,
} from "@stremiox/core";
import { checkThemeCompatibility } from "./compatibility.js";
import { parseThemeManifest, resolveThemeFile, ThemeManifestError } from "./manifest.js";
import {
  assertSafePackageDirectory,
  assertSafePackageFile,
  copySafeFile,
  getThemeDirectory,
  getThemeManifestPath,
  getThemeStagingDirectory,
  getThemesHome,
  hashSafeFile,
  readSafeJsonFile,
  readThemeContext,
} from "./paths.js";
import { writeThemeContext } from "./registry.js";
import {
  MAX_THEME_CSS_BYTES,
  type InstallThemeOptions,
  type IntegrityCoverage,
  type ThemeCompatibilityContext,
  type ThemeInstallResult,
  type ThemeIntegrityReport,
  type ThemeManifest,
} from "./types.js";

interface ValidatedThemeFiles {
  files: string[];
  totalCssBytes: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function validateThemeFiles(
  root: string,
  manifest: ThemeManifest,
): Promise<{ value?: ValidatedThemeFiles; issues: string[] }> {
  const issues: string[] = [];
  const files = [...manifest.files.css, ...manifest.files.assets];
  let totalCssBytes = 0;

  try {
    await assertSafePackageDirectory(root, "theme package");
  } catch (error) {
    return { issues: [messageOf(error)] };
  }

  for (const relativePath of files) {
    try {
      const safe = await assertSafePackageFile(root, relativePath, relativePath);
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashSafeFile(safe.path, relativePath)) !== expected) {
        issues.push(`integrity mismatch: ${relativePath}`);
      }
      if (manifest.files.css.includes(relativePath)) {
        totalCssBytes += safe.size;
      }
    } catch (error) {
      issues.push(`${relativePath}: ${messageOf(error)}`);
    }
  }

  if (totalCssBytes > MAX_THEME_CSS_BYTES) {
    issues.push(`theme CSS exceeds ${MAX_THEME_CSS_BYTES} bytes`);
  }
  return issues.length === 0
    ? { value: { files, totalCssBytes }, issues }
    : { issues };
}

/** Report which declared files still lack a SHA-256 hash. */
export function integrityCoverage(manifest: ThemeManifest): IntegrityCoverage {
  const files = [...manifest.files.css, ...manifest.files.assets];
  const missingHashes = files.filter((file) => manifest.integrity[file] === undefined);
  return { files, missingHashes, complete: missingHashes.length === 0 };
}

/**
 * Strict verification for callers that require full manifest integrity.
 * Legacy CLI installs keep `integrity` optional, but Marketplace-style
 * consumers can call this helper (or verifyInstalledThemeIntegrity) and
 * reject packages where `complete` is false.
 */
export async function verifyThemeIntegrity(
  root: string,
  manifest: ThemeManifest,
): Promise<ThemeIntegrityReport> {
  const coverage = integrityCoverage(manifest);
  const issues: string[] = coverage.missingHashes.map(
    (file) => `missing integrity hash: ${file}`,
  );
  for (const file of coverage.files) {
    const expected = manifest.integrity[file];
    if (expected === undefined) continue;
    try {
      const safe = await assertSafePackageFile(root, file, file);
      if ((await hashSafeFile(safe.path, file)) !== expected) {
        issues.push(`integrity mismatch: ${file}`);
      }
    } catch (error) {
      issues.push(`${file}: ${messageOf(error)}`);
    }
  }
  return {
    complete: coverage.complete,
    valid: issues.length === 0,
    missingHashes: coverage.missingHashes,
    issues,
  };
}

export async function verifyInstalledThemeIntegrity(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ThemeIntegrityReport> {
  let manifest: ThemeManifest;
  try {
    manifest = parseThemeManifest(
      await readSafeJsonFile(getThemeManifestPath(id, env), `${id}/manifest.json`),
    );
  } catch (error) {
    return { complete: false, valid: false, missingHashes: [], issues: [messageOf(error)] };
  }
  return verifyThemeIntegrity(getThemeDirectory(id, env), manifest);
}

export async function installTheme(
  options: InstallThemeOptions,
): Promise<OperationResult<ThemeInstallResult>> {
  const env = options.env ?? process.env;
  const source = path.resolve(options.source);
  try {
    await assertSafePackageDirectory(source, "Theme source");
  } catch (error) {
    return fail("cancelled", messageOf(error));
  }

  let manifest: ThemeManifest;
  try {
    const manifestPath = await assertSafePackageFile(source, "manifest.json", "manifest.json");
    manifest = parseThemeManifest(await readSafeJsonFile(manifestPath.path, "manifest.json"));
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
      await copySafeFile(resolveThemeFile(source, relativePath), destination, relativePath);
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashSafeFile(destination, relativePath)) !== expected) {
        throw new Error(`copied file failed integrity verification: ${relativePath}`);
      }
    }

    if (await pathExists(target)) {
      throw new Error(`theme target appeared during install: ${target}`);
    }

    // Context is written *before* the final rename so a failed context write
    // cannot leave an installed-but-unregistered package behind.
    if (options.compatibility) {
      const contextualized = await writeThemeContext(options.compatibility, env);
      if (contextualized.status !== "ok") {
        throw new Error(`compatibility context update failed: ${contextualized.message}`);
      }
    }

    await ensureDirectory(getThemesHome(env));
    try {
      await rename(staging, target);
    } catch (error) {
      if (options.compatibility && storedContext) {
        await writeThemeContext({
          shellVersion: storedContext.shellVersion,
          uiBuild: storedContext.uiBuild,
        }, env).catch(() => undefined);
      }
      throw error;
    }
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    return fail("error", messageOf(error));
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
    manifest = parseThemeManifest(
      await readSafeJsonFile(getThemeManifestPath(id, env), `${id}/manifest.json`),
    );
  } catch (error) {
    return [messageOf(error)];
  }
  const validation = await validateThemeFiles(root, manifest);
  return validation.issues;
}
