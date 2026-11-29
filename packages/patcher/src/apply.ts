import {
  fail,
  parseVersion,
  parseVersionRange,
  satisfiesRange,
  type OperationResult,
} from "@stremiox/core";
import { applyManagedLauncher } from "./launcher.js";
import { applyShortcutArguments } from "./shortcut.js";
import type { ApplyPatchResult, PatchOptions } from "./types.js";

/** Only the Stremio shell versions reviewed for these patch strategies. */
export const SUPPORTED_STREMIO_VERSION_RANGE = ">=4.4.0 <=4.4.181";

export function isSupportedStremioVersion(version: string | null | undefined): boolean {
  if (!version) return false;
  const parsed = parseVersion(version);
  const range = parseVersionRange(SUPPORTED_STREMIO_VERSION_RANGE);
  if (!parsed || !range) return false;
  return satisfiesRange(parsed, range);
}

export async function applyPatch(
  options: PatchOptions,
): Promise<OperationResult<ApplyPatchResult>> {
  const version = options.installation?.version;
  if (!isSupportedStremioVersion(version)) {
    return fail(
      "incompatible",
      `Missing or incompatible Stremio version: ${version ?? "unknown"}. Supported range: ${SUPPORTED_STREMIO_VERSION_RANGE}`,
    );
  }
  if (options.strategyId === "managed-launcher") {
    return applyManagedLauncher(options);
  }
  if (options.strategyId === "shortcut-arguments") {
    return applyShortcutArguments(options);
  }
  return fail("incompatible", "Unknown patch strategy");
}
