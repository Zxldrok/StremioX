import path from "node:path";
import { isFile } from "@stremiox/core";
import type { InstallationPaths, InstallationValidation } from "./types.js";

export type FileProbe = (target: string) => Promise<boolean>;

export function installationPathsFromRoot(root: string): InstallationPaths {
  return {
    root,
    executablePath: path.win32.join(root, "stremio.exe"),
    serverPath: path.win32.join(root, "server.js"),
    runtimePath: path.win32.join(root, "stremio-runtime.exe"),
  };
}

export function installationRootFromExecutable(executablePath: string): string | undefined {
  if (path.win32.basename(executablePath).toLowerCase() !== "stremio.exe") return undefined;
  return path.win32.dirname(executablePath);
}

export async function validateInstallationPaths(
  root: string,
  fileExists: FileProbe = isFile,
): Promise<InstallationValidation> {
  const paths = installationPathsFromRoot(root);
  const checks: Array<[keyof InstallationPaths, string]> = [
    ["executablePath", paths.executablePath],
    ["serverPath", paths.serverPath],
    ["runtimePath", paths.runtimePath],
  ];
  const missing: string[] = [];
  for (const [label, target] of checks) {
    if (!(await fileExists(target))) missing.push(label);
  }
  return { ...paths, valid: missing.length === 0, missing };
}

export function dedupeRoots(roots: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const root of roots) {
    const normalized = path.win32.resolve(root).toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(root);
  }
  return result;
}
