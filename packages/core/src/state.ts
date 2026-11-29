import path from "node:path";
import { fail, type OperationResult } from "./types.js";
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

const NULLABLE_STRING_FIELDS = [
  "installationId",
  "detectedStremioVersion",
  "activeStrategyId",
  "appliedAt",
  "lastBackupId",
] as const;

const STRING_ARRAY_FIELDS = ["enabledThemes", "enabledExtensions"] as const;

/** Validates a parsed state document without ever inventing a replacement for it. */
export function validateState(value: unknown): StremioXState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("State file must contain a JSON object");
  }
  const record = value as Record<string, unknown>;
  // Some callers persist partial state documents; an absent version means v1.
  if (record.version !== undefined && record.version !== 1) {
    throw new Error(`Unsupported state version: ${String(record.version)}`);
  }

  const state = createEmptyState();
  for (const field of NULLABLE_STRING_FIELDS) {
    const candidate = record[field];
    if (candidate === undefined || candidate === null) continue;
    if (typeof candidate !== "string") {
      throw new Error(`State field ${field} must be a string or null`);
    }
    state[field] = candidate;
  }
  for (const field of STRING_ARRAY_FIELDS) {
    const candidate = record[field];
    if (candidate === undefined) continue;
    if (
      !Array.isArray(candidate) ||
      candidate.some((entry) => typeof entry !== "string")
    ) {
      throw new Error(`State field ${field} must be an array of strings`);
    }
    state[field] = [...candidate] as string[];
  }
  return state;
}

/**
 * Explicit, non-throwing form of state loading. A corrupt or unsupported file
 * is reported as an error; the file itself is never rewritten or deleted.
 */
export async function readStateResult(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<StremioXState>> {
  const statePath = getStatePath(env);
  if (!(await isFile(statePath))) {
    return { status: "ok", message: "state is empty", data: createEmptyState() };
  }
  let parsed: unknown;
  try {
    parsed = await readJsonFile<unknown>(statePath);
  } catch (error) {
    return {
      status: "error",
      message: `Corrupt state file preserved at ${statePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  try {
    return {
      status: "ok",
      message: "state loaded",
      data: validateState(parsed),
    };
  } catch (error) {
    return {
      status: "error",
      message: `Invalid state file preserved at ${statePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

/** Fail-closed wrapper for callers that cannot handle an explicit error result. */
export async function readState(
  env: NodeJS.ProcessEnv = process.env,
): Promise<StremioXState> {
  const result = await readStateResult(env);
  if (result.status !== "ok" || !result.data) {
    const message = `Cannot read StremioX state: ${result.message}`;
    console.error(message);
    throw new Error(message);
  }
  return result.data;
}

export async function writeState(
  state: StremioXState,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult> {
  try {
    const existing = await readStateResult(env);
    if (existing.status === "error") {
      return fail("error", `Refusing to overwrite ${existing.message}`);
    }
    // Callers historically write partial state objects; readState validates
    // the stored document instead of silently resetting a corrupt file.
    await atomicWriteJson(getStatePath(env), state);
    return { status: "ok", message: "state written" };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
