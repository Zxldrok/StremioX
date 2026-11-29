import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { getStremioXHome, readJsonFile } from "@stremiox/core";
import type { ExtensionCompatibilityContext } from "./types.js";

export function getExtensionsHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "extensions");
}

export function getExtensionDirectory(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getExtensionsHome(env), id);
}

export function getExtensionManifestPath(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getExtensionDirectory(id, env), "manifest.json");
}

export function getExtensionStagingDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getExtensionsHome(env), ".staging");
}

export function getExtensionTrashDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getExtensionsHome(env), ".trash");
}

export function getExtensionContextPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getExtensionsHome(env), "context.json");
}

/**
 * Filesystem helpers used by install/verify/compose.
 *
 * A package is untrusted input: every regular file is opened with O_NOFOLLOW
 * after an lstat (no symlinks), every intermediate directory is checked with
 * lstat, hard links (nlink > 1) are rejected, and the realpath of each file
 * must stay inside the realpath of the package root. This prevents a package
 * from reading or copying files outside its own directory (including TOCTOU
 * tricks against a plain `stat` + `readFile` sequence).
 */

export interface SafePackageFile {
  path: string;
  size: number;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function assertSafePackageDirectory(
  root: string,
  label: string,
): Promise<void> {
  let info;
  try {
    info = await lstat(root);
  } catch (error) {
    throw new Error(`${label} is not accessible: ${describe(error)}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`${label} must not be a symbolic link`);
  }
  if (!info.isDirectory()) {
    throw new Error(`${label} must be a directory`);
  }
}

export async function assertSafeRegularFile(
  target: string,
  label: string,
): Promise<SafePackageFile> {
  let info;
  try {
    info = await lstat(target);
  } catch (error) {
    throw new Error(`${label} is not accessible: ${describe(error)}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`${label} must not be a symbolic link`);
  }
  if (!info.isFile()) {
    throw new Error(`${label} must be a regular file`);
  }
  if (info.nlink !== 1) {
    throw new Error(`${label} must not be a hard link`);
  }
  return { path: target, size: info.size };
}

export async function assertSafePackageFile(
  root: string,
  relativePath: string,
  label: string,
): Promise<SafePackageFile> {
  await assertSafePackageDirectory(root, label);
  const segments = relativePath.split("/");
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    let info;
    try {
      info = await lstat(current);
    } catch (error) {
      throw new Error(`${label} directory is not accessible: ${describe(error)}`);
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error(`${label} contains an unsafe directory: ${segment}`);
    }
  }
  const last = segments[segments.length - 1] ?? relativePath;
  const target = path.join(current, last);
  const safe = await assertSafeRegularFile(target, label);

  let realRoot: string;
  let realTarget: string;
  try {
    [realRoot, realTarget] = await Promise.all([realpath(root), realpath(target)]);
  } catch (error) {
    throw new Error(`${label} could not be resolved: ${describe(error)}`);
  }
  const inside = path.relative(realRoot, realTarget);
  if (inside.startsWith("..") || path.isAbsolute(inside)) {
    throw new Error(`${label} escapes the package directory`);
  }
  return safe;
}

/** Open with O_NOFOLLOW; fstat again so a swap after lstat cannot be exploited. */
async function withSafeHandle<T>(
  target: string,
  label: string,
  action: (handle: Awaited<ReturnType<typeof open>>) => Promise<T>,
): Promise<T> {
  await assertSafeRegularFile(target, label);
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    throw new Error(`${label} could not be opened safely: ${describe(error)}`);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1) {
      throw new Error(`${label} changed while being opened`);
    }
    return await action(handle);
  } finally {
    await handle.close();
  }
}

export async function readSafeBuffer(target: string, label: string): Promise<Buffer> {
  return withSafeHandle(target, label, (handle) => handle.readFile());
}

export async function readSafeTextFile(target: string, label: string): Promise<string> {
  return (await readSafeBuffer(target, label)).toString("utf8");
}

export async function readSafeJsonFile<T>(target: string, label: string): Promise<T> {
  return JSON.parse(await readSafeTextFile(target, label)) as T;
}

export async function hashSafeFile(target: string, label: string): Promise<string> {
  return withSafeHandle(target, label, async (handle) => {
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream()) {
      hash.update(chunk as Buffer);
    }
    return hash.digest("hex");
  });
}

/** Copy verified bytes instead of delegating to copyFile(), which follows links. */
export async function copySafeFile(
  source: string,
  destination: string,
  label: string,
): Promise<void> {
  const contents = await readSafeBuffer(source, label);
  await writeFile(destination, contents, { flag: "wx" });
}

export async function readExtensionContext(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExtensionCompatibilityContext | undefined> {
  try {
    const parsed = await readJsonFile<Partial<ExtensionCompatibilityContext>>(
      getExtensionContextPath(env),
    );
    if (parsed.version !== 1) return undefined;
    if (parsed.shellVersion !== null && typeof parsed.shellVersion !== "string") return undefined;
    if (parsed.uiBuild !== null && typeof parsed.uiBuild !== "string") return undefined;
    return {
      version: 1,
      shellVersion: parsed.shellVersion ?? null,
      uiBuild: parsed.uiBuild ?? null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return undefined;
  }
}
