import path from "node:path";
import { atomicWriteJson, getStremioXHome, isFile, readJsonFile } from "@stremiox/core";
import type { PatchPlan } from "./types.js";

function activePatchPath(env: NodeJS.ProcessEnv): string {
  return path.join(getStremioXHome(env), "active-patch.json");
}

export async function readActivePatch(
  env: NodeJS.ProcessEnv = process.env,
): Promise<PatchPlan | undefined> {
  const target = activePatchPath(env);
  if (!(await isFile(target))) return undefined;
  try {
    const parsed = await readJsonFile<PatchPlan>(target);
    if (parsed.strategyId !== "managed-launcher" && parsed.strategyId !== "shortcut-arguments") {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export async function writeActivePatch(
  plan: PatchPlan,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await atomicWriteJson(activePatchPath(env), plan);
}

export async function clearActivePatch(
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const target = activePatchPath(env);
  if (await isFile(target)) {
    const { rm } = await import("node:fs/promises");
    await rm(target, { force: true });
  }
}
