import { isWindowsProcessRunning } from "@stremiox/core";

export interface MutationGuardOptions {
  confirmed?: boolean;
  processRunning?: () => Promise<boolean>;
}

async function defaultProcessRunning(): Promise<boolean> {
  return (
    (await isWindowsProcessRunning("stremio.exe")) ||
    (await isWindowsProcessRunning("stremio-runtime.exe"))
  );
}

/** Fail closed off Windows: the process guard relies on tasklist.exe. */
export async function isStremioProcessRunning(
  options: { processRunning?: (() => Promise<boolean>) | undefined } = {},
): Promise<boolean> {
  if (process.platform !== "win32") return true;
  const check = options.processRunning ?? defaultProcessRunning;
  return check();
}

export async function mutationBlockReason(
  options: MutationGuardOptions,
): Promise<string | undefined> {
  if (options.confirmed !== true) {
    return "This mutation requires explicit confirmation (--confirm)";
  }
  if (process.platform !== "win32") {
    return "Stremio patching is only supported on Windows";
  }
  let running = false;
  try {
    running = await isStremioProcessRunning({ processRunning: options.processRunning });
  } catch (error) {
    return `Could not check whether Stremio is running: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
  if (running) return "Close Stremio before applying or removing a patch";
  return undefined;
}
