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
  readTextFile,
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
  getExtensionDirectory,
  getExtensionManifestPath,
  getExtensionStagingDirectory,
  getExtensionsHome,
  readExtensionContext,
} from "./paths.js";
import { writeExtensionContext } from "./registry.js";
import {
  MAX_EXTENSION_JS_BYTES,
  type ExtensionCompatibilityContext,
  type ExtensionInstallResult,
  type ExtensionManifest,
  type InstallExtensionOptions,
} from "./types.js";

interface ValidatedFiles {
  files: string[];
  cssBytes: number;
}

async function validateFiles(
  root: string,
  manifest: ExtensionManifest,
): Promise<{ value?: ValidatedFiles; issues: string[] }> {
  const issues: string[] = [];
  const files = [manifest.entrypoint, ...manifest.files.css, ...manifest.files.assets];
  let cssBytes = 0;

  for (const relativePath of files) {
    const sourcePath = resolveExtensionFile(root, relativePath);
    if (!(await isFile(sourcePath))) {
      issues.push(`missing file: ${relativePath}`);
      continue;
    }
    const expected = manifest.integrity[relativePath];
    if (expected && (await hashFile(sourcePath)) !== expected) {
      issues.push(`integrity mismatch: ${relativePath}`);
    }
    if (relativePath === manifest.entrypoint) {
      const info = await stat(sourcePath);
      if (info.size > MAX_EXTENSION_JS_BYTES) {
        issues.push(`entrypoint exceeds ${MAX_EXTENSION_JS_BYTES} bytes`);
      }
      const source = await readTextFile(sourcePath);
      issues.push(...scanExtensionSource(source));
    }
    if (manifest.files.css.includes(relativePath)) {
      const info = await stat(sourcePath);
      cssBytes += info.size;
    }
  }

  if (cssBytes > 512 * 1024) issues.push("extension CSS exceeds 512 KiB");
  return issues.length === 0
    ? { value: { files, cssBytes }, issues }
    : { issues };
}

export async function installExtension(
  options: InstallExtensionOptions,
): Promise<OperationResult<ExtensionInstallResult>> {
  const env = options.env ?? process.env;
  const source = path.resolve(options.source);
  if (!(await isDirectory(source))) {
    return fail("cancelled", `Extension source is not a directory: ${source}`);
  }

  let manifest: ExtensionManifest;
  try {
    manifest = parseExtensionManifest(
      await readJsonFile<unknown>(path.join(source, "manifest.json")),
    );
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
      await copyFile(resolveExtensionFile(source, relativePath), destination);
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashFile(destination)) !== expected) {
        throw new Error(`copied file failed integrity verification: ${relativePath}`);
      }
    }
    if (await pathExists(target)) {
      throw new Error(`extension target appeared during install: ${target}`);
    }
    await ensureDirectory(getExtensionsHome(env));
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    return fail("error", error instanceof Error ? error.message : String(error));
  }

  if (options.compatibility) {
    const contextualized = await writeExtensionContext(options.compatibility, env);
    if (contextualized.status !== "ok") {
      return fail(
        "error",
        `Extension installed at ${target}, but context update failed: ${contextualized.message}`,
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
      await readJsonFile<unknown>(getExtensionManifestPath(id, env)),
    );
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  return (await validateFiles(root, manifest)).issues;
}
