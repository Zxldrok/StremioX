import path from "node:path";
import { getStremioXHome } from "@stremiox/core";

const BACKUP_ID_PATTERN = /^\d{8}-\d{6}-[a-f0-9]{8}$/;

export function isValidBackupId(id: string): boolean {
  return BACKUP_ID_PATTERN.test(id);
}

export function getBackupsDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "backups");
}

export function getBackupDirectory(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (!isValidBackupId(id)) throw new Error(`Invalid backup id: ${id}`);
  return path.join(getBackupsDirectory(env), id);
}

export function getManifestPath(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getBackupDirectory(id, env), "manifest.json");
}

export function getBackupFilesDirectory(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getBackupDirectory(id, env), "files");
}
