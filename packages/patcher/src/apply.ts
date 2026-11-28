import { fail, type OperationResult } from "@stremiox/core";
import { applyManagedLauncher } from "./launcher.js";
import { applyShortcutArguments } from "./shortcut.js";
import type { ApplyPatchResult, PatchOptions } from "./types.js";

export async function applyPatch(
  options: PatchOptions,
): Promise<OperationResult<ApplyPatchResult>> {
  if (options.strategyId === "managed-launcher") {
    return applyManagedLauncher(options);
  }
  if (options.strategyId === "shortcut-arguments") {
    return applyShortcutArguments(options);
  }
  return fail("incompatible", "Unknown patch strategy");
}
