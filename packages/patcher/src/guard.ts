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

export async function mutationBlockReason(
  options: MutationGuardOptions,
): Promise<string | undefined> {
  if (options.confirmed !== true) {
    return "This mutation requires explicit confirmation (--confirm)";
  }
  const check = options.processRunning ?? defaultProcessRunning;
  let running = false;
  try {
    running = await check();
  } catch (error) {
    return `Could not check whether Stremio is running: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
  if (running) return "Close Stremio before applying or removing a patch";
  return undefined;
}
