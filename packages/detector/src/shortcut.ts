import os from "node:os";
import path from "node:path";
import { getAppDataDirectory } from "@stremiox/core";
import { runPowerShell } from "./command.js";
import type { CommandRunner, ShortcutInfo } from "./types.js";

export function shortcutScript(shortcutPath: string): string {
  const escaped = shortcutPath.replace(/'/g, "''");
  return String.raw`
& {
  $ShortcutPath = '${escaped}'
  if (-not (Test-Path -LiteralPath $ShortcutPath)) { exit 2 }
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($ShortcutPath)
  [pscustomobject]@{
    TargetPath      = [string]$shortcut.TargetPath
    Arguments       = [string]$shortcut.Arguments
    WorkingDirectory = [string]$shortcut.WorkingDirectory
  } | ConvertTo-Json -Compress
}
`;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function parseShortcutInfo(stdout: string, shortcutPath: string): ShortcutInfo {
  const info: ShortcutInfo = { path: shortcutPath };
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return info;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return info;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return info;
  const record = parsed as Record<string, unknown>;
  const targetPath = optionalString(record.TargetPath);
  const argumentsValue = optionalString(record.Arguments);
  const workingDirectory = optionalString(record.WorkingDirectory);
  if (targetPath !== undefined) info.targetPath = targetPath;
  if (argumentsValue !== undefined) info.arguments = argumentsValue;
  if (workingDirectory !== undefined) info.workingDirectory = workingDirectory;
  return info;
}

export async function queryShortcut(
  shortcutPath: string,
  runner: CommandRunner,
): Promise<ShortcutInfo> {
  const output = await runPowerShell(shortcutScript(shortcutPath), runner);
  if (output.exitCode !== 0) return { path: shortcutPath };
  return parseShortcutInfo(output.stdout, shortcutPath);
}

export function defaultShortcutPaths(env: NodeJS.ProcessEnv = process.env): string[] {
  const appData = getAppDataDirectory(env);
  const userProfile = env.USERPROFILE ?? os.homedir();
  const publicDesktop = env.PUBLIC ?? "C:\\Users\\Public";
  return [
    path.join(
      appData,
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs",
      "Stremio",
      "Stremio.lnk",
    ),
    path.join(userProfile, "Desktop", "Stremio.lnk"),
    path.join(publicDesktop, "Desktop", "Stremio.lnk"),
  ];
}
