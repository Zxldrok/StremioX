import { fail, type OperationResult } from "@stremiox/core";
import { clearActivePatch, readActivePatch } from "./active.js";
import { removeManagedLauncher } from "./launcher.js";
import { removeShortcutArguments } from "./shortcut.js";
import type { RemovePatchResult } from "./types.js";

export interface RemovePatchOptions {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  processRunning?: () => Promise<boolean>;
}

export async function removePatch(
  options: RemovePatchOptions = {},
): Promise<OperationResult<RemovePatchResult>> {
  const env = options.env ?? process.env;
  const plan = await readActivePatch(env);
  if (!plan) {
    return fail("error", "No active StremioX patch was found");
  }

  let result: OperationResult<RemovePatchResult>;
  if (plan.strategyId === "managed-launcher") {
    result = await removeManagedLauncher(plan, options);
  } else if (plan.strategyId === "shortcut-arguments") {
    result = await removeShortcutArguments(plan, options);
  } else {
    return fail("incompatible", "Unknown active patch strategy");
  }

  if (result.status === "ok") {
    await clearActivePatch(env);
  }
  return result;
}
