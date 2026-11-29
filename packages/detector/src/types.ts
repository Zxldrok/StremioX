import type { VersionInfo } from "./versioninfo.js";

export interface CommandOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type CommandRunner = (
  command: string,
  args: readonly string[],
) => Promise<CommandOutput>;

export interface RegistryEntry {
  keyPath: string;
  displayName?: string;
  displayVersion?: string;
  publisher?: string;
  installLocation?: string;
  uninstallString?: string;
}

export interface ShortcutInfo {
  path: string;
  targetPath?: string;
  arguments?: string;
  workingDirectory?: string;
}

export interface InstallationPaths {
  root: string;
  executablePath: string;
  serverPath: string;
  runtimePath: string;
}

export interface InstallationValidation extends InstallationPaths {
  valid: boolean;
  missing: string[];
}

export type DetectionConfidence =
  | "registry-shortcut-validated"
  | "registry-validated"
  | "shortcut-validated"
  | "path-validated"
  | "partial";

export interface StremioInstallation extends InstallationPaths {
  installationId: string;
  /** Desktop executable version; not the web shell version or the UI build. */
  version: string | null;
  displayName: string | null;
  publisher: string | null;
  sources: string[];
  confidence: DetectionConfidence;
  serverHash?: string;
  /** Shell channel resolved from server.js, used by the shell runtime detector. */
  shellSourceUrl?: string | null;
  versionInfo?: VersionInfo;
}

export type DetectionStatus = "found" | "not-found" | "error";

export interface DetectionResult {
  status: DetectionStatus;
  message: string;
  candidates: string[];
  installation?: StremioInstallation;
  warnings: string[];
}
