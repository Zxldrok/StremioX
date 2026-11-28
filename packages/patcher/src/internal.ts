import { readFile } from "node:fs/promises";
import path from "node:path";
import { getBackupDirectory, loadBackupManifest, resolveBackupFile } from "@stremiox/backup";
import { atomicWriteFile } from "@stremiox/core";

export async function restoreBackupBytes(
  backupId: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const manifest = await loadBackupManifest(backupId, { env });
  const backupDirectory = getBackupDirectory(backupId, env);
  for (const record of manifest.files) {
    const source = resolveBackupFile(backupDirectory, record.backupPath);
    if (!source) throw new Error(`Unsafe backup path: ${record.backupPath}`);
    await atomicWriteFile(path.win32.resolve(record.originalPath), await readFile(source));
  }
}
