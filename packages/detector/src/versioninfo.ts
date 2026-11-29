import { runPowerShell } from "./command.js";
import type { CommandRunner } from "./types.js";

export interface VersionInfo {
  fileVersion?: string;
  productVersion?: string;
  productName?: string;
  companyName?: string;
  fileDescription?: string;
}

export function versionInfoScript(executablePath: string): string {
  const escaped = executablePath.replace(/'/g, "''");
  return String.raw`
& {
  $Path = '${escaped}'
  $info = (Get-Item -LiteralPath $Path -ErrorAction Stop).VersionInfo
  [pscustomobject]@{
    FileVersion     = [string]$info.FileVersion
    ProductVersion  = [string]$info.ProductVersion
    ProductName     = [string]$info.ProductName
    CompanyName     = [string]$info.CompanyName
    FileDescription = [string]$info.FileDescription
  } | ConvertTo-Json -Compress
}
`;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function parseVersionInfo(stdout: string): VersionInfo | undefined {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const record = parsed as Record<string, unknown>;
  const info: VersionInfo = {};
  const fileVersion = optionalString(record.FileVersion);
  const productVersion = optionalString(record.ProductVersion);
  const productName = optionalString(record.ProductName);
  const companyName = optionalString(record.CompanyName);
  const fileDescription = optionalString(record.FileDescription);
  if (fileVersion !== undefined) info.fileVersion = fileVersion;
  if (productVersion !== undefined) info.productVersion = productVersion;
  if (productName !== undefined) info.productName = productName;
  if (companyName !== undefined) info.companyName = companyName;
  if (fileDescription !== undefined) info.fileDescription = fileDescription;
  return Object.keys(info).length > 0 ? info : undefined;
}

export async function queryVersionInfo(
  executablePath: string,
  runner: CommandRunner,
): Promise<VersionInfo | undefined> {
  const output = await runPowerShell(versionInfoScript(executablePath), runner);
  if (output.exitCode !== 0) return undefined;
  return parseVersionInfo(output.stdout);
}
