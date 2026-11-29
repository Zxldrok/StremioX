import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  canonicalPath,
  getBackupDirectory,
  loadBackupManifest,
  resolveBackupFile,
  resolveSafeBackupTarget,
  verifyBackup,
  type BackupTargetPolicy,
} from "@stremiox/backup";
import { atomicWriteFile, hashFile, isFile } from "@stremiox/core";
import { isStremioProcessRunning } from "./guard.js";

export interface RestoreBackupBytesOptions extends BackupTargetPolicy {
  processRunning?: (() => Promise<boolean>) | undefined;
  /** Expected hash of each target immediately before the restore. */
  expectedCurrentHashes?: Readonly<Record<string, string>>;
  /** Expected hash of each target after the restore (for example previousHash). */
  expectedHashes?: Readonly<Record<string, string>>;
}

/** Hash-map keys must use the same canonical path form as backup manifests. */
async function targetKey(target: string): Promise<string> {
  return (await canonicalPath(path.win32.resolve(target))).toLowerCase();
}

function hashBytes(contents: Uint8Array): string {
  return createHash("sha256").update(contents).digest("hex");
}

/** Confirms a patch plan's previousHash really is the hash stored in its backup. */
export async function assertBackupHashes(
  backupId: string,
  expectedHashes: Readonly<Record<string, string>>,
  env: NodeJS.ProcessEnv = process.env,
  policy: BackupTargetPolicy = {},
): Promise<void> {
  const verification = await verifyBackup(backupId, { env, ...policy });
  if (!verification.valid) {
    throw new Error(`Backup ${backupId} failed verification: ${verification.issues.join("; ")}`);
  }
  const manifest = await loadBackupManifest(backupId, { env });
  for (const record of manifest.files) {
    const expected = expectedHashes[await targetKey(record.originalPath)];
    if (expected !== undefined && expected !== record.sha256) {
      throw new Error(`previousHash verification failed for ${record.originalPath}`);
    }
  }
}

/**
 * Guarded rollback helper. Unlike a raw copy, this verifies the backup and
 * the target before every write, and re-checks that Stremio is not running.
 */
export async function restoreBackupBytes(
  backupId: string,
  env: NodeJS.ProcessEnv = process.env,
  options: RestoreBackupBytesOptions = {},
): Promise<void> {
  const policy: BackupTargetPolicy = {
    ...(options.allowedRoots ? { allowedRoots: options.allowedRoots } : {}),
    ...(options.allowedTargets ? { allowedTargets: options.allowedTargets } : {}),
  };
  const processCheck = () => isStremioProcessRunning({ processRunning: options.processRunning });

  const verification = await verifyBackup(backupId, { env, ...policy });
  if (!verification.valid) {
    throw new Error(`Backup ${backupId} failed verification: ${verification.issues.join("; ")}`);
  }
  if (await processCheck()) {
    throw new Error("Close Stremio before restoring a patch backup");
  }

  const manifest = await loadBackupManifest(backupId, { env });
  const backupDirectory = getBackupDirectory(backupId, env);
  for (const record of manifest.files) {
    if (await processCheck()) {
      throw new Error("Close Stremio before restoring a patch backup");
    }
    const target = await resolveSafeBackupTarget(
      path.win32.resolve(record.originalPath),
      env,
      { ...policy, allowMissing: true },
    );
    const key = await targetKey(record.originalPath);
    const expectedCurrent = options.expectedCurrentHashes?.[key];
    if (expectedCurrent !== undefined && (await isFile(target))) {
      const currentHash = await hashFile(target);
      if (currentHash !== expectedCurrent) {
        throw new Error(`Refusing to overwrite changed target during rollback: ${target}`);
      }
    }

    const source = resolveBackupFile(backupDirectory, record.backupPath);
    if (!source) throw new Error(`Unsafe backup path: ${record.backupPath}`);
    const contents = await readFile(source);
    if (hashBytes(contents) !== record.sha256) {
      throw new Error(`Backup hash mismatch during rollback: ${record.originalPath}`);
    }
    await atomicWriteFile(target, contents);
    const restoredHash = await hashFile(target);
    if (restoredHash !== record.sha256) {
      throw new Error(`Restored hash mismatch: ${target}`);
    }
    const expected = options.expectedHashes?.[key];
    if (expected !== undefined && restoredHash !== expected) {
      throw new Error(`previousHash verification failed during rollback: ${target}`);
    }
  }
}
