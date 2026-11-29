import path from "node:path";
import { getLocalAppDataDirectory, hashFile, hashText, isFile, parseVersion, versionToString } from "@stremiox/core";
import { defaultCommandRunner } from "./command.js";
import {
  candidateRootsFromRegistry,
  installRootFromUninstallString,
  isStremioRegistryEntry,
  queryRegistryEntries,
} from "./registry.js";
import { defaultShortcutPaths, queryShortcut } from "./shortcut.js";
import type {
  CommandRunner,
  DetectionConfidence,
  DetectionResult,
  StremioInstallation,
} from "./types.js";
import { readShellSourceUrlFromServer } from "./shell.js";
import { queryVersionInfo, type VersionInfo } from "./versioninfo.js";
import {
  dedupeRoots,
  installationPathsFromRoot,
  installationRootFromExecutable,
  validateInstallationPaths,
  type FileProbe,
} from "./validation.js";

export interface DetectOptions {
  env?: NodeJS.ProcessEnv;
  runner?: CommandRunner;
  shortcutPaths?: readonly string[];
  knownRoots?: readonly string[];
  fileExists?: FileProbe;
}

interface RootCandidate {
  root: string;
  sources: string[];
  priority: number;
  identityValidated: boolean;
}

function defaultKnownRoots(env: NodeJS.ProcessEnv): string[] {
  const localAppData = getLocalAppDataDirectory(env);
  const programFiles = env.ProgramFiles ?? "C:\\Program Files";
  const programFilesX86 = env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  return [
    path.win32.join(localAppData, "Programs", "LNV", "Stremio-4"),
    path.win32.join(localAppData, "Programs", "Stremio"),
    path.win32.join(programFiles, "Stremio"),
    path.win32.join(programFilesX86, "Stremio"),
  ];
}

function chooseConfidence(sources: readonly string[]): DetectionConfidence {
  const hasRegistry = sources.some((source) => source.startsWith("registry"));
  const hasShortcut = sources.some((source) => source.startsWith("shortcut"));
  if (hasRegistry && hasShortcut) return "registry-shortcut-validated";
  if (hasRegistry) return "registry-validated";
  if (hasShortcut) return "shortcut-validated";
  return "path-validated";
}

function hasStremioProductIdentity(info: VersionInfo | undefined): boolean {
  if (!info) return false;
  const identity = `${info.productName ?? ""} ${info.fileDescription ?? ""}`.toLowerCase();
  const publisher = (info.companyName ?? "").toLowerCase();
  return (
    identity.includes("stremio") &&
    (publisher.includes("stremio") || publisher.includes("smart code"))
  );
}

function preferredVersion(infoVersion: string | undefined, registryVersion: string | undefined): string | null {
  const candidates = [infoVersion, registryVersion];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const parsed = parseVersion(candidate);
    if (parsed) return versionToString(parsed);
  }
  return null;
}

export async function detectStremioInstallation(
  options: DetectOptions = {},
): Promise<DetectionResult> {
  const env = options.env ?? process.env;
  const runner = options.runner ?? defaultCommandRunner;
  const fileExists = options.fileExists ?? isFile;
  const warnings: string[] = [];
  const candidates: RootCandidate[] = [];

  function addRoot(
    root: string | undefined,
    source: string,
    priority: number,
    identityValidated = false,
  ): void {
    if (!root || root.length === 0) return;
    const normalized = path.win32.resolve(root).toLowerCase();
    const existing = candidates.find(
      (candidate) => path.win32.resolve(candidate.root).toLowerCase() === normalized,
    );
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source);
      existing.priority = Math.max(existing.priority, priority);
      existing.identityValidated ||= identityValidated;
      return;
    }
    candidates.push({ root, sources: [source], priority, identityValidated });
  }

  let registryError: string | undefined;
  try {
    const entries = await queryRegistryEntries(runner);
    for (const entry of entries) {
      const validated = isStremioRegistryEntry(entry);
      addRoot(entry.installLocation, `registry:${entry.keyPath}`, 30, validated);
      const uninstallRoot = entry.uninstallString
        ? installRootFromUninstallString(entry.uninstallString)
        : undefined;
      addRoot(uninstallRoot, `registry:${entry.keyPath}:uninstall`, 30, validated);
    }
    // Kept for compatibility with callers that rely on the aggregate helper.
    for (const root of candidateRootsFromRegistry(entries)) {
      addRoot(root, "registry:uninstall-string", 30);
    }
  } catch (error) {
    registryError = error instanceof Error ? error.message : String(error);
    warnings.push(`Registry detection unavailable: ${registryError}`);
  }

  for (const root of options.knownRoots ?? defaultKnownRoots(env)) {
    addRoot(root, "known-path", 10);
  }

  const shortcutPaths = options.shortcutPaths ?? defaultShortcutPaths(env);
  for (const shortcutPath of shortcutPaths) {
    if (!(await fileExists(shortcutPath))) continue;
    try {
      const shortcut = await queryShortcut(shortcutPath, runner);
      if (shortcut.targetPath) {
        addRoot(
          installationRootFromExecutable(shortcut.targetPath),
          `shortcut:${shortcutPath}`,
          20,
          path.win32.basename(shortcut.targetPath).toLowerCase() === "stremio.exe",
        );
      }
    } catch (error) {
      warnings.push(
        `Could not read shortcut ${shortcutPath}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  const ordered = [...candidates].sort((left, right) => right.priority - left.priority);
  const attemptedRoots = dedupeRoots(ordered.map((candidate) => candidate.root));

  for (const candidate of ordered) {
    const validation = await validateInstallationPaths(candidate.root, fileExists);
    if (!validation.valid) continue;

    const versionInfo = await queryVersionInfo(validation.executablePath, runner);
    const registryVersion = versionInfo?.productVersion;
    const version = preferredVersion(versionInfo?.fileVersion, registryVersion);
    const identityValid = candidate.identityValidated && hasStremioProductIdentity(versionInfo);
    if (!identityValid) {
      warnings.push(
        "Installation identity was not confirmed by product name and publisher metadata; confidence lowered",
      );
    }
    const installation: StremioInstallation = {
      ...installationPathsFromRoot(candidate.root),
      installationId: await hashText(candidate.root.toLowerCase()),
      version,
      displayName: versionInfo?.productName ?? null,
      publisher: versionInfo?.companyName ?? null,
      sources: candidate.sources,
      confidence: identityValid ? chooseConfidence(candidate.sources) : "partial",
    };
    if (versionInfo) installation.versionInfo = versionInfo;

    try {
      const serverHash = await hashFile(validation.serverPath);
      installation.serverHash = serverHash;
    } catch (error) {
      warnings.push(
        `Could not hash server.js: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const shellSourceUrl = await readShellSourceUrlFromServer(validation.serverPath);
    if (shellSourceUrl) installation.shellSourceUrl = shellSourceUrl;
    else warnings.push("Stremio shell channel could not be read from server.js");

    if (version === null) {
      warnings.push("Stremio version could not be parsed; compatibility checks must refuse to apply.");
    }

    return {
      status: "found",
      message: "Stremio installation detected and validated",
      candidates: attemptedRoots,
      installation,
      warnings,
    };
  }

  return {
    status: registryError ? "error" : "not-found",
    message:
      attemptedRoots.length === 0
        ? "No Stremio installation candidates were found"
        : "Stremio candidates were found but required files were missing",
    candidates: attemptedRoots,
    warnings,
  };
}
