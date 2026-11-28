import { readdir } from "node:fs/promises";
import { isDirectory, readJsonFile } from "@stremiox/core";
import { getBackupsDirectory, isValidBackupId, getManifestPath } from "./paths.js";
import type { BackupManifest, BackupSummary } from "./types.js";

export interface ListBackupsOptions {
  env?: NodeJS.ProcessEnv;
}

function isBackupManifest(value: unknown): value is BackupManifest {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && Array.isArray(record.files);
}

export async function listBackups(
  options: ListBackupsOptions = {},
): Promise<BackupSummary[]> {
  const env = options.env ?? process.env;
  const backupsDirectory = getBackupsDirectory(env);
  if (!(await isDirectory(backupsDirectory))) return [];

  const entries = await readdir(backupsDirectory, { withFileTypes: true });
  const summaries: BackupSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidBackupId(entry.name)) continue;
    try {
      const manifest = await readJsonFile<unknown>(
        getManifestPath(entry.name, env),
      );
      if (!isBackupManifest(manifest)) throw new Error("invalid manifest");
      const summary: BackupSummary = {
        id: manifest.id,
        createdAt:
          typeof manifest.createdAt === "string" ? manifest.createdAt : "unknown",
        label: typeof manifest.label === "string" ? manifest.label : null,
        stremioVersion:
          typeof manifest.stremioVersion === "string" ? manifest.stremioVersion : null,
        fileCount: manifest.files.length,
        readable: true,
        integrity: "unknown",
      };
      summaries.push(summary);
    } catch {
      summaries.push({
        id: entry.name,
        createdAt: "unknown",
        label: null,
        stremioVersion: null,
        fileCount: 0,
        readable: false,
        integrity: "invalid",
      });
    }
  }
  return summaries.sort((left, right) => right.id.localeCompare(left.id));
}
