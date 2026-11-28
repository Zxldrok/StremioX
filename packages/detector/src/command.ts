import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CommandOutput, CommandRunner } from "./types.js";

const execFileAsync = promisify(execFile);

export const defaultCommandRunner: CommandRunner = async (command, args) => {
  try {
    const { stdout, stderr } = await execFileAsync(command, [...args], {
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });
    return {
      stdout: typeof stdout === "string" ? stdout : String(stdout),
      stderr: typeof stderr === "string" ? stderr : String(stderr),
      exitCode: 0,
    };
  } catch (error) {
    const candidate = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string;
    };
    return {
      stdout:
        typeof candidate.stdout === "string"
          ? candidate.stdout
          : candidate.stdout?.toString("utf8") ?? "",
      stderr:
        typeof candidate.stderr === "string"
          ? candidate.stderr
          : candidate.stderr?.toString("utf8") ?? "",
      exitCode: typeof candidate.code === "number" ? candidate.code : 1,
    };
  }
};

export async function runPowerShell(
  script: string,
  runner: CommandRunner = defaultCommandRunner,
): Promise<CommandOutput> {
  return runner("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    script,
  ]);
}
