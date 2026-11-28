import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function isWindowsProcessRunning(
  imageName: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (process.platform !== "win32") return false;
  const { stdout } = await execFileAsync(
    "tasklist.exe",
    ["/FI", `IMAGENAME eq ${imageName}`, "/NH", "/FO", "CSV"],
    { env, windowsHide: true },
  );
  return stdout.toLowerCase().includes(`"${imageName.toLowerCase()}"`);
}
