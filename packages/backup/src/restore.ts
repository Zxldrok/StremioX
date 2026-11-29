import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  atomicWriteFile,
  fail,
  hashFile,
  isWindowsProcessRunning,
  ok,
  type OperationResult,
} from "@stremiox/core";
import { createBackup } from "./create.js";
import { getBackupDirectory } from "./paths.js";
import {
  resolveSafeBackupTarget,
  type BackupTargetPolicy,
} from "./safety.js";
import type { BackupFileRecord, BackupManifest, RestoreReport } from "./types.js";
import { loadBackupManifest, resolveBackupFile, verifyBackup } from "./verify.js";

export interface RestoreBackupOptions extends BackupTargetPolicy {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  processRunning?: () => Promise<boolean>;
  now?: Date;
}

async function defaultProcessRunning(): Promise<boolean> {
  // Restoring a Windows installation from another platform cannot be guarded
  // by tasklist.exe, so refuse instead of assuming Stremio is closed.
  if (process.platform !== "win32") return true;
  return (
    (await isWindowsProcessRunning("stremio.exe")) ||
    (await isWindowsProcessRunning("stremio-runtime.exe"))
  );
}

async function writeRecords(
  backupId: string,
  records: readonly BackupFileRecord[],
  backupDirectory: string,
  env: NodeJS.ProcessEnv,
  policy: BackupTargetPolicy,
  processRunning: () => Promise<boolean>,
): Promise<string[]> {
  const verification = await verifyBackup(backupId, { env, ...policy });
  if (!verification.valid) {
    throw new Error(`Backup ${backupId} failed verification: ${verification.issues.join("; ")}`);
  }

  const written: string[] = [];
  for (const record of records) {
    // Re-check as close as possible to every write: Stremio may have started
    // while the safety backup was being created.
    if (await processRunning()) {
      throw new Error("Close Stremio before restoring a backup");
    }
    const target = await resolveSafeBackupTarget(
      path.win32.resolve(record.originalPath),
      env,
      { ...policy, allowMissing: true },
    );
    const source = resolveBackupFile(backupDirectory, record.backupPath);
    if (!source) throw new Error(`Unsafe backup path: ${record.backupPath}`);
    const contents = await readFile(source);
    await atomicWriteFile(target, contents);
    const restoredHash = await hashFile(target);
    if (restoredHash !== record.sha256) {
      throw new Error(`Restored hash mismatch: ${target}`);
    }
    written.push(target);
  }
  return written;
}

export async function restoreBackup(
  id: string,
  options: RestoreBackupOptions = {},
): Promise<OperationResult<RestoreReport>> {
  const env = options.env ?? process.env;
  const policy: BackupTargetPolicy = {
    ...(options.allowedRoots ? { allowedRoots: options.allowedRoots } : {}),
    ...(options.allowedTargets ? { allowedTargets: options.allowedTargets } : {}),
  };

  if (process.platform !== "win32") {
    return fail("error", "Backup restore is only supported on Windows");
  }
  if (options.confirmed !== true) {
    return fail("cancelled", "Restore requires explicit confirmation (--confirm)");
  }

  const verification = await verifyBackup(id, { env, ...policy });
  if (!verification.valid) {
    return fail(
      "error",
      `Backup ${id} failed verification: ${verification.issues.join("; ")}`,
    );
  }

  const processCheck = options.processRunning ?? defaultProcessRunning;
  let running = false;
  try {
    running = await processCheck();
  } catch (error) {
    return fail(
      "error",
      `Could not check whether Stremio is running: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  if (running) {
    return fail("error", "Close Stremio before restoring a backup");
  }

  let manifest: BackupManifest;
  try {
    manifest = await loadBackupManifest(id, { env });
  } catch (error) {
    return fail("error", error instanceof Error ? error.message : String(error));
  }

  const safety = await createBackup({
    env,
    targets: manifest.files.map((record) => record.originalPath),
    label: `pre-restore:${id}`,
    stremioVersion: manifest.stremioVersion,
    installationId: manifest.installationId,
    restoreOf: id,
    now: options.now ?? new Date(),
    ...policy,
  });
  if (safety.status !== "ok" || !safety.data) {
    return fail("error", `Safety backup failed: ${safety.message}`);
  }
  const safetyManifest = safety.data;

  try {
    const restoredFiles = await writeRecords(
      id,
      manifest.files,
      getBackupDirectory(id, env),
      env,
      policy,
      processCheck,
    );
    return ok(
      {
        backupId: id,
        safetyBackupId: safetyManifest.id,
        restoredFiles,
      },
      `Restored backup ${id}; safety backup ${safetyManifest.id} was created first`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const rollbackErrors: string[] = [];
    try {
      await writeRecords(
        safetyManifest.id,
        safetyManifest.files,
        getBackupDirectory(safetyManifest.id, env),
        env,
        policy,
        processCheck,
      );
    } catch (rollbackError) {
      rollbackErrors.push(
        rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
      );
    }
    const suffix =
      rollbackErrors.length > 0
        ? ` Automatic rollback also failed: ${rollbackErrors.join("; ")}`
        : " Automatic rollback from the safety backup succeeded.";
    return fail(
      "restoration-required",
      `Restore failed: ${message}.${suffix}`,
    );
  }
}
