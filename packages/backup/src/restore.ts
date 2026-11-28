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
import { isSafeBackupTarget } from "./safety.js";
import type { BackupFileRecord, BackupManifest, RestoreReport } from "./types.js";
import { loadBackupManifest, resolveBackupFile, verifyBackup } from "./verify.js";

export interface RestoreBackupOptions {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  processRunning?: () => Promise<boolean>;
  now?: Date;
}

async function defaultProcessRunning(): Promise<boolean> {
  return (
    (await isWindowsProcessRunning("stremio.exe")) ||
    (await isWindowsProcessRunning("stremio-runtime.exe"))
  );
}

async function writeRecords(
  records: readonly BackupFileRecord[],
  backupDirectory: string,
  env: NodeJS.ProcessEnv,
): Promise<string[]> {
  const written: string[] = [];
  for (const record of records) {
    const target = path.win32.resolve(record.originalPath);
    if (!isSafeBackupTarget(target, env)) {
      throw new Error(`Refusing to restore a forbidden path: ${target}`);
    }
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

  if (options.confirmed !== true) {
    return fail("cancelled", "Restore requires explicit confirmation (--confirm)");
  }

  const verification = await verifyBackup(id, { env });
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
  });
  if (safety.status !== "ok" || !safety.data) {
    return fail("error", `Safety backup failed: ${safety.message}`);
  }
  const safetyManifest = safety.data;

  try {
    const restoredFiles = await writeRecords(
      manifest.files,
      getBackupDirectory(id, env),
      env,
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
        safetyManifest.files,
        getBackupDirectory(safetyManifest.id, env),
        env,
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
