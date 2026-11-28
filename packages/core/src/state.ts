import path from "node:path";
import type { OperationResult } from "./types.js";
import { atomicWriteJson, isFile, readJsonFile } from "./fs.js";
import { getStremioXHome } from "./paths.js";

export interface StremioXState {
  version: 1;
  installationId: string | null;
  detectedStremioVersion: string | null;
  activeStrategyId: string | null;
  appliedAt: string | null;
  enabledThemes: string[];
  enabledExtensions: string[];
  lastBackupId: string | null;
}

export function createEmptyState(): StremioXState {
  return {
    version: 1,
    installationId: null,
    detectedStremioVersion: null,
    activeStrategyId: null,
    appliedAt: null,
    enabledThemes: [],
    enabledExtensions: [],
    lastBackupId: null,
  };
}

export function getStatePath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "state.json");
}

export async function readState(
  env: NodeJS.ProcessEnv = process.env,
): Promise<StremioXState> {
  const statePath = getStatePath(env);
  if (!(await isFile(statePath))) return createEmptyState();
  try {
    const parsed = await readJsonFile<Partial<StremioXState>>(statePath);
    return { ...createEmptyState(), ...parsed };
  } catch {
    return createEmptyState();
  }
}

export async function writeState(
  state: StremioXState,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult> {
  try {
    await atomicWriteJson(getStatePath(env), state);
    return { status: "ok", message: "state written" };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
