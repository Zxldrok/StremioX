import { lstat } from "node:fs/promises";
import path from "node:path";
import { hashFile, isFile, readJsonFile } from "@stremiox/core";
import { getBackupDirectory, getManifestPath, isValidBackupId } from "./paths.js";
import {
  canonicalPath,
  canonicalPolicy,
  isSafeBackupTarget,
  type BackupTargetPolicy,
} from "./safety.js";
import type {
  BackupManifest,
  BackupVerification,
  FileVerification,
} from "./types.js";

export interface VerifyBackupOptions extends BackupTargetPolicy {
  env?: NodeJS.ProcessEnv;
}

function isBackupManifest(value: unknown): value is BackupManifest {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.formatVersion === 1 &&
    typeof record.id === "string" &&
    Array.isArray(record.files)
  );
}

function isBackupFileRecord(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.originalPath === "string" &&
    typeof record.backupPath === "string" &&
    typeof record.sha256 === "string" &&
    typeof record.size === "number" &&
    typeof record.lastModified === "string"
  );
}

export function resolveBackupFile(backupDirectory: string, backupPath: string): string | undefined {
  if (path.isAbsolute(backupPath) || path.win32.isAbsolute(backupPath)) return undefined;
  const segments = backupPath.split(/[\\/]/);
  if (segments.some((segment) => segment === ".." || segment === "." || segment.length === 0)) {
    return undefined;
  }
  const resolved = path.join(backupDirectory, ...segments);
  const relative = path.win32.relative(
    path.win32.resolve(backupDirectory),
    path.win32.resolve(resolved),
  );
  if (relative.length === 0 || relative.startsWith("..") || path.win32.isAbsolute(relative)) {
    return undefined;
  }
  return resolved;
}

export async function loadBackupManifest(
  id: string,
  options: VerifyBackupOptions = {},
): Promise<BackupManifest> {
  if (!isValidBackupId(id)) throw new Error(`Invalid backup id: ${id}`);
  const env = options.env ?? process.env;
  const manifest = await readJsonFile<unknown>(getManifestPath(id, env));
  if (!isBackupManifest(manifest)) throw new Error(`Invalid manifest for backup ${id}`);
  if (manifest.id !== id) throw new Error(`Backup id mismatch in manifest ${id}`);
  if (!manifest.files.every(isBackupFileRecord)) {
    throw new Error(`Invalid file records in manifest ${id}`);
  }
  return manifest;
}

export async function verifyBackup(
  id: string,
  options: VerifyBackupOptions = {},
): Promise<BackupVerification> {
  const env = options.env ?? process.env;
  const issues: string[] = [];
  const warnings: string[] = [];
  const files: FileVerification[] = [];
  const policy: BackupTargetPolicy = {
    ...(options.allowedRoots ? { allowedRoots: options.allowedRoots } : {}),
    ...(options.allowedTargets ? { allowedTargets: options.allowedTargets } : {}),
  };
  let manifest: BackupManifest;

  try {
    manifest = await loadBackupManifest(id, { env });
  } catch (error) {
    return {
      id,
      valid: false,
      issues: [error instanceof Error ? error.message : String(error)],
      warnings,
      drift: false,
      files,
    };
  }

  const backupDirectory = getBackupDirectory(id, env);
  const canonical = await canonicalPolicy(policy);
  for (const record of manifest.files) {
    // Manifest paths may have been recorded with a Windows 8.3 short path;
    // compare them in the same canonical form as the allowlist.
    const target = await canonicalPath(path.win32.resolve(record.originalPath));
    if (!isSafeBackupTarget(target, env, canonical)) {
      issues.push(`Unsafe original path in manifest: ${record.originalPath}`);
      files.push({
        originalPath: record.originalPath,
        backupHashValid: false,
        originalHashValid: null,
      });
      continue;
    }

    const backupFile = resolveBackupFile(backupDirectory, record.backupPath);
    if (!backupFile) {
      issues.push(`Unsafe backup path in manifest: ${record.backupPath}`);
      files.push({
        originalPath: record.originalPath,
        backupHashValid: false,
        originalHashValid: null,
      });
      continue;
    }

    let backupHashValid = false;
    try {
      const backupInfo = await lstat(backupFile);
      if (backupInfo.isSymbolicLink() || !backupInfo.isFile() || backupInfo.nlink > 1) {
        throw new Error("backup file is not a plain file");
      }
      backupHashValid = (await hashFile(backupFile)) === record.sha256;
      if (!backupHashValid) issues.push(`Backup hash mismatch: ${record.originalPath}`);
    } catch (error) {
      issues.push(
        `Cannot read backup file for ${record.originalPath}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    let originalHashValid: boolean | null = null;
    if (await isFile(record.originalPath)) {
      try {
        originalHashValid = (await hashFile(record.originalPath)) === record.sha256;
        if (!originalHashValid) {
          warnings.push(`Original file has changed since backup: ${record.originalPath}`);
        }
      } catch (error) {
        warnings.push(
          `Cannot read original file ${record.originalPath}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    } else {
      warnings.push(`Original file is missing: ${record.originalPath}`);
    }

    files.push({ originalPath: record.originalPath, backupHashValid, originalHashValid });
  }

  return {
    id,
    valid: issues.length === 0,
    issues,
    warnings,
    drift: warnings.length > 0,
    files,
  };
}
