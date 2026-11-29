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
import { checkExtensionCompatibility } from "./compatibility.js";
import {
  ExtensionManifestError,
  parseExtensionManifest,
  resolveExtensionFile,
  scanExtensionSource,
} from "./manifest.js";
import {
  assertSafePackageDirectory,
  assertSafePackageFile,
  copySafeFile,
  getExtensionDirectory,
  getExtensionManifestPath,
  getExtensionStagingDirectory,
  getExtensionsHome,
  hashSafeFile,
  readSafeJsonFile,
  readSafeTextFile,
  readExtensionContext,
} from "./paths.js";
import { writeExtensionContext } from "./registry.js";
import {
  MAX_EXTENSION_JS_BYTES,
  type ExtensionCompatibilityContext,
  type ExtensionInstallResult,
  type ExtensionIntegrityReport,
  type ExtensionManifest,
  type InstallExtensionOptions,
  type IntegrityCoverage,
} from "./types.js";

interface ValidatedFiles {
  files: string[];
  cssBytes: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function validateFiles(
  root: string,
  manifest: ExtensionManifest,
): Promise<{ value?: ValidatedFiles; issues: string[] }> {
  const issues: string[] = [];
  const files = [manifest.entrypoint, ...manifest.files.css, ...manifest.files.assets];
  let cssBytes = 0;

  try {
    await assertSafePackageDirectory(root, "extension package");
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
      if (relativePath === manifest.entrypoint) {
        if (safe.size > MAX_EXTENSION_JS_BYTES) {
          issues.push(`entrypoint exceeds ${MAX_EXTENSION_JS_BYTES} bytes`);
        }
        issues.push(...scanExtensionSource(await readSafeTextFile(safe.path, relativePath)));
      }
      if (manifest.files.css.includes(relativePath)) {
        cssBytes += safe.size;
      }
    } catch (error) {
      issues.push(`${relativePath}: ${messageOf(error)}`);
    }
  }

  if (cssBytes > 512 * 1024) issues.push("extension CSS exceeds 512 KiB");
  return issues.length === 0
    ? { value: { files, cssBytes }, issues }
    : { issues };
}

/** Report which declared files still lack a SHA-256 hash. */
export function integrityCoverage(manifest: ExtensionManifest): IntegrityCoverage {
  const files = [manifest.entrypoint, ...manifest.files.css, ...manifest.files.assets];
  const missingHashes = files.filter((file) => manifest.integrity[file] === undefined);
  return { files, missingHashes, complete: missingHashes.length === 0 };
}

/**
 * Strict verification for callers that require full manifest integrity.
 * Legacy CLI installs keep `integrity` optional, but Marketplace-style
 * consumers can call this helper (or verifyInstalledExtensionIntegrity) and
 * reject packages where `complete` is false.
 */
export async function verifyExtensionIntegrity(
  root: string,
  manifest: ExtensionManifest,
): Promise<ExtensionIntegrityReport> {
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

export async function verifyInstalledExtensionIntegrity(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExtensionIntegrityReport> {
  let manifest: ExtensionManifest;
  try {
    manifest = parseExtensionManifest(
      await readSafeJsonFile(getExtensionManifestPath(id, env), `${id}/manifest.json`),
    );
  } catch (error) {
    return { complete: false, valid: false, missingHashes: [], issues: [messageOf(error)] };
  }
  return verifyExtensionIntegrity(getExtensionDirectory(id, env), manifest);
}

export async function installExtension(
  options: InstallExtensionOptions,
): Promise<OperationResult<ExtensionInstallResult>> {
  const env = options.env ?? process.env;
  const source = path.resolve(options.source);
  try {
    await assertSafePackageDirectory(source, "Extension source");
  } catch (error) {
    return fail("cancelled", messageOf(error));
  }

  let manifest: ExtensionManifest;
  try {
    const manifestPath = await assertSafePackageFile(source, "manifest.json", "manifest.json");
    manifest = parseExtensionManifest(await readSafeJsonFile(manifestPath.path, "manifest.json"));
  } catch (error) {
    const message = error instanceof ExtensionManifestError || error instanceof Error
      ? error.message
      : String(error);
    return fail("incompatible", `Invalid extension manifest: ${message}`);
  }

  const storedContext: ExtensionCompatibilityContext | undefined = await readExtensionContext(env);
  const context: ExtensionCompatibilityContext = {
    version: 1,
    shellVersion: options.compatibility?.shellVersion === undefined
      ? storedContext?.shellVersion ?? null
      : options.compatibility.shellVersion,
    uiBuild: options.compatibility?.uiBuild === undefined
      ? storedContext?.uiBuild ?? null
      : options.compatibility.uiBuild,
    updatedAt: storedContext?.updatedAt ?? new Date().toISOString(),
  };
  const compatibility = checkExtensionCompatibility(manifest, context);
  if (!compatibility.compatible) {
    return fail("incompatible", compatibility.issues.join("; "));
  }

  const validation = await validateFiles(source, manifest);
  if (!validation.value) {
    return fail("incompatible", validation.issues.join("; "));
  }

  const target = getExtensionDirectory(manifest.id, env);
  if (await pathExists(target)) {
    return fail(
      "cancelled",
      `Extension '${manifest.id}' is already installed; uninstall it first`,
    );
  }

  const staging = path.join(
    getExtensionStagingDirectory(env),
    `${manifest.id}-${Date.now()}-${randomBytes(4).toString("hex")}`,
  );
  await rm(staging, { recursive: true, force: true });

  try {
    await ensureDirectory(staging);
    await atomicWriteJson(path.join(staging, "manifest.json"), manifest);
    for (const relativePath of validation.value.files) {
      const destination = resolveExtensionFile(staging, relativePath);
      await ensureDirectory(path.dirname(destination));
      await copySafeFile(resolveExtensionFile(source, relativePath), destination, relativePath);
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashSafeFile(destination, relativePath)) !== expected) {
        throw new Error(`copied file failed integrity verification: ${relativePath}`);
      }
    }
    if (await pathExists(target)) {
      throw new Error(`extension target appeared during install: ${target}`);
    }

    // Context is written *before* the final rename so a failed context write
    // cannot leave an installed-but-unregistered package behind.
    if (options.compatibility) {
      const contextualized = await writeExtensionContext(options.compatibility, env);
      if (contextualized.status !== "ok") {
        throw new Error(`compatibility context update failed: ${contextualized.message}`);
      }
    }

    await ensureDirectory(getExtensionsHome(env));
    try {
      await rename(staging, target);
    } catch (error) {
      if (options.compatibility && storedContext) {
        await writeExtensionContext({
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
    `Extension '${manifest.id}' installed`,
  );
}

export async function verifyInstalledExtensionFiles(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const root = getExtensionDirectory(id, env);
  let manifest: ExtensionManifest;
  try {
    manifest = parseExtensionManifest(
      await readSafeJsonFile(getExtensionManifestPath(id, env), `${id}/manifest.json`),
    );
  } catch (error) {
    return [messageOf(error)];
  }
  return (await validateFiles(root, manifest)).issues;
}
