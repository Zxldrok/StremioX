import { randomBytes } from "node:crypto";
import { rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  atomicWriteJson,
  copyFileIfExists,
  ensureDirectory,
  fail,
  hashFile,
  ok,
  type OperationResult,
} from "@stremiox/core";
import { defaultShortcutPaths } from "@stremiox/detector";
import {
  getBackupDirectory,
  getBackupFilesDirectory,
  getManifestPath,
} from "./paths.js";
import { resolveSafeBackupTarget, type BackupTargetPolicy } from "./safety.js";
import type { BackupFileRecord, BackupManifest } from "./types.js";

export interface CreateBackupOptions extends BackupTargetPolicy {
  env?: NodeJS.ProcessEnv;
  targets?: readonly string[];
  label?: string;
  stremioVersion?: string | null;
  installationId?: string | null;
  restoreOf?: string;
  now?: Date;
}

function createBackupId(now: Date): string {
  const stamp = [
    now.getFullYear().toString().padStart(4, "0"),
    (now.getMonth() + 1).toString().padStart(2, "0"),
    now.getDate().toString().padStart(2, "0"),
  ].join("");
  const time = [
    now.getHours().toString().padStart(2, "0"),
    now.getMinutes().toString().padStart(2, "0"),
    now.getSeconds().toString().padStart(2, "0"),
  ].join("");
  return `${stamp}-${time}-${randomBytes(4).toString("hex")}`;
}

export function defaultProtectedTargets(env: NodeJS.ProcessEnv = process.env): string[] {
  return defaultShortcutPaths(env);
}

function validateLabel(label: string | undefined): string | undefined {
  if (label === undefined) return undefined;
  if (label.length === 0 || label.length > 200) {
    throw new Error("Backup label must be between 1 and 200 characters");
  }
  if (/[\r\n\t\u0000-\u001f]/.test(label)) {
    throw new Error("Backup label contains unsupported control characters");
  }
  return label;
}

async function isSafeFileForBackup(
  target: string,
  env: NodeJS.ProcessEnv,
  policy: BackupTargetPolicy,
): Promise<boolean> {
  try {
    await resolveSafeBackupTarget(target, env, policy);
    return true;
  } catch {
    return false;
  }
}

export async function createBackup(
  options: CreateBackupOptions = {},
): Promise<OperationResult<BackupManifest>> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const id = createBackupId(now);
  const backupDirectory = getBackupDirectory(id, env);
  const filesDirectory = getBackupFilesDirectory(id, env);
  const policy: BackupTargetPolicy = {
    ...(options.allowedRoots ? { allowedRoots: options.allowedRoots } : {}),
    ...(options.allowedTargets ? { allowedTargets: options.allowedTargets } : {}),
  };
  let createdDirectory = false;

  try {
    const label = validateLabel(options.label);
    const explicitTargets = options.targets !== undefined && options.targets.length > 0;
    const defaults = defaultProtectedTargets(env);
    const existingDefaults: string[] = [];
    if (!explicitTargets) {
      for (const target of defaults) {
        if (await isSafeFileForBackup(target, env, policy)) existingDefaults.push(target);
      }
    }
    const requestedTargets = explicitTargets ? options.targets ?? [] : existingDefaults;
    if (requestedTargets.length === 0) {
      return fail("error", "No backup targets were provided or found");
    }

    const seen = new Set<string>();
    const targets: string[] = [];
    for (const target of requestedTargets) {
      const resolved = await resolveSafeBackupTarget(target, env, policy);
      const key = resolved.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push(resolved);
    }

    await ensureDirectory(filesDirectory);
    createdDirectory = true;

    const records: BackupFileRecord[] = [];
    for (const [index, target] of targets.entries()) {
      const backupPath = path.posix.join("files", index.toString());
      const destination = path.join(backupDirectory, ...backupPath.split("/"));
      if (!(await copyFileIfExists(target, destination))) {
        throw new Error(`Backup source disappeared: ${target}`);
      }
      const originalHash = await hashFile(target);
      const copiedHash = await hashFile(destination);
      if (originalHash !== copiedHash) {
        return fail("error", `Backup copy verification failed for ${target}`);
      }
      const info = await stat(target);
      const record: BackupFileRecord = {
        originalPath: target,
        backupPath,
        sha256: copiedHash,
        size: info.size,
        lastModified: info.mtime.toISOString(),
      };
      records.push(record);
    }

    const manifest: BackupManifest = {
      formatVersion: 1,
      id,
      createdAt: now.toISOString(),
      stremioVersion: options.stremioVersion ?? null,
      installationId: options.installationId ?? null,
      files: records,
    };
    if (label !== undefined) manifest.label = label;
    if (options.restoreOf !== undefined) manifest.restoreOf = options.restoreOf;

    await atomicWriteJson(getManifestPath(id, env), manifest);
    return ok(manifest, `Backup created: ${id}`);
  } catch (error) {
    if (createdDirectory) {
      await rm(backupDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
    return fail("error", error instanceof Error ? error.message : String(error));
  }
}
