import path from "node:path";
import { hashFile, isFile, readJsonFile } from "@stremiox/core";
import { getBackupDirectory, getManifestPath, isValidBackupId } from "./paths.js";
import type {
  BackupManifest,
  BackupVerification,
  FileVerification,
} from "./types.js";

export interface VerifyBackupOptions {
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

export function resolveBackupFile(backupDirectory: string, backupPath: string): string | undefined {
  if (path.isAbsolute(backupPath) || backupPath.split(/[\\/]/).includes("..")) {
    return undefined;
  }
  return path.join(backupDirectory, ...backupPath.split(/[\\/]/));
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
  for (const record of manifest.files) {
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
