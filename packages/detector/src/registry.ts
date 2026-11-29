import path from "node:path";
import { runPowerShell } from "./command.js";
import type { CommandRunner, RegistryEntry } from "./types.js";

export const REGISTRY_QUERY_SCRIPT = String.raw`
$roots = @(
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
Get-ItemProperty -Path $roots -ErrorAction SilentlyContinue |
  Where-Object { [string]$_.DisplayName -like 'Stremio*' } |
  ForEach-Object {
    [pscustomobject]@{
      PSPath          = [string]$_.PSPath
      DisplayName     = [string]$_.DisplayName
      DisplayVersion  = [string]$_.DisplayVersion
      Publisher       = [string]$_.Publisher
      InstallLocation = [string]$_.InstallLocation
      UninstallString = [string]$_.UninstallString
    }
  } | ConvertTo-Json -Compress -Depth 3
`;

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function normalizeKeyPath(psPath: string): string {
  let result = psPath.replace(/^Microsoft\.PowerShell\.Core\\Registry::/i, "");
  result = result.replace(/^Registry::/i, "");
  result = result.replace(/^HKEY_CURRENT_USER\\/i, "HKCU\\");
  result = result.replace(/^HKEY_LOCAL_MACHINE\\/i, "HKLM\\");
  return result;
}

export function parseRegistryEntries(stdout: string): RegistryEntry[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const entries: RegistryEntry[] = [];

  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const record = row as Record<string, unknown>;
    const rawPath = optionalString(record.PSPath);
    if (!rawPath) continue;

    const entry: RegistryEntry = { keyPath: normalizeKeyPath(rawPath) };
    const displayName = optionalString(record.DisplayName);
    const displayVersion = optionalString(record.DisplayVersion);
    const publisher = optionalString(record.Publisher);
    const installLocation = optionalString(record.InstallLocation);
    const uninstallString = optionalString(record.UninstallString);
    if (displayName !== undefined) entry.displayName = displayName;
    if (displayVersion !== undefined) entry.displayVersion = displayVersion;
    if (publisher !== undefined) entry.publisher = publisher;
    if (installLocation !== undefined) entry.installLocation = installLocation;
    if (uninstallString !== undefined) entry.uninstallString = uninstallString;
    entries.push(entry);
  }

  return entries;
}

/** Registry identity must look like Stremio before it can raise confidence. */
export function isStremioRegistryEntry(entry: RegistryEntry): boolean {
  const name = entry.displayName?.toLowerCase() ?? "";
  const publisher = entry.publisher?.toLowerCase() ?? "";
  return name.includes("stremio") && (publisher.includes("stremio") || publisher.includes("smart code"));
}

export async function queryRegistryEntries(
  runner: CommandRunner,
): Promise<RegistryEntry[]> {
  const output = await runPowerShell(REGISTRY_QUERY_SCRIPT, runner);
  if (output.exitCode !== 0) {
    throw new Error(
      `registry query failed: ${output.stderr.trim() || `exit ${output.exitCode}`}`,
    );
  }
  return parseRegistryEntries(output.stdout);
}

const NON_INSTALLER_EXECUTABLES = new Set([
  "msiexec.exe",
  "rundll32.exe",
  "cmd.exe",
  "powershell.exe",
  "pwsh.exe",
]);

export function installRootFromUninstallString(uninstallString: string): string | undefined {
  let executable: string | undefined;
  if (uninstallString.trimStart().startsWith('"')) {
    const quoted = /^\s*"([^"]+)"/.exec(uninstallString);
    executable = quoted?.[1];
  } else {
    // Unquoted paths with spaces are common in uninstall strings; keep
    // everything up to the first executable suffix as the candidate path.
    const unquoted = /^\s*(.*?\.exe)(?=\s|$)/i.exec(uninstallString);
    executable = unquoted?.[1]?.trim();
  }
  if (!executable || !/\.exe$/i.test(executable)) return undefined;

  const name = path.win32.basename(executable).toLowerCase();
  if (NON_INSTALLER_EXECUTABLES.has(name) || !/^uninst/i.test(name)) return undefined;
  return path.win32.dirname(executable);
}

export function candidateRootsFromRegistry(entries: readonly RegistryEntry[]): string[] {
  const roots: string[] = [];
  for (const entry of entries) {
    const location = entry.installLocation;
    if (location && location.length > 0) roots.push(location);
    const uninstall = entry.uninstallString;
    if (uninstall) {
      const root = installRootFromUninstallString(uninstall);
      if (root) roots.push(root);
    }
  }
  return roots;
}
