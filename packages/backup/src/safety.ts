import { lstat, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getAppDataDirectory, getStremioXHome } from "@stremiox/core";
import { defaultShortcutPaths } from "@stremiox/detector";

/**
 * Optional authorisation for out-of-the-box targets. The CLI never supplies
 * these, so ordinary absolute paths are rejected by default. Callers that
 * manage a specific file (for example the patcher's chosen shortcut) may pass
 * that exact target explicitly.
 */
export interface BackupTargetPolicy {
  allowedRoots?: readonly string[];
  allowedTargets?: readonly string[];
}

export interface ResolveSafeTargetOptions extends BackupTargetPolicy {
  allowMissing?: boolean;
}

function normalize(value: string): string {
  return path.win32.resolve(value).toLowerCase();
}

function managedTargets(env: NodeJS.ProcessEnv): string[] {
  return [
    ...defaultShortcutPaths(env),
    path.join(getStremioXHome(env), "launchers", "StremioX.cmd"),
  ];
}

function shortcutDirectories(env: NodeJS.ProcessEnv): string[] {
  const appData = getAppDataDirectory(env);
  const userProfile = env.USERPROFILE ?? os.homedir();
  const publicDesktop = env.PUBLIC ?? "C:\\Users\\Public";
  return [
    path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Stremio"),
    path.join(userProfile, "Desktop"),
    path.join(publicDesktop, "Desktop"),
  ];
}

function isNamedStremioShortcut(target: string, env: NodeJS.ProcessEnv): boolean {
  const normalized = normalize(target);
  return shortcutDirectories(env).some(
    (directory) =>
      normalize(path.win32.dirname(normalized)) === normalize(directory) &&
      /^stremio.*\.lnk$/i.test(path.win32.basename(normalized)),
  );
}

function isExplicitlyAllowed(target: string, policy: BackupTargetPolicy): boolean {
  const normalized = normalize(target);
  return (policy.allowedTargets ?? []).some(
    (allowed) => normalize(allowed) === normalized,
  );
}

export function isInsideDirectory(target: string, directory: string): boolean {
  const relative = path.win32.relative(normalize(directory), normalize(target));
  return relative.length === 0 || (!relative.startsWith("..") && !path.win32.isAbsolute(relative));
}

/** Synchronous compatibility check. Use resolveSafeBackupTarget for writes. */
export function isForbiddenBackupTarget(
  target: string,
  env: NodeJS.ProcessEnv = process.env,
  policy: BackupTargetPolicy = {},
): boolean {
  const normalized = normalize(target);
  const stremioUserData = path.join(getAppDataDirectory(env), "stremio");
  // Stremio user data is never eligible, even for an explicitly authorised caller.
  if (isInsideDirectory(normalized, stremioUserData)) return true;
  // The managed launcher lives in StremioXHome but is an approved target.
  if (isExplicitlyAllowed(normalized, policy)) return false;
  if (managedTargets(env).some((managed) => normalize(managed) === normalized)) return false;

  return isInsideDirectory(normalized, getStremioXHome(env));
}

/** Synchronous compatibility check. Use resolveSafeBackupTarget for writes. */
export function isSafeBackupTarget(
  target: string,
  env: NodeJS.ProcessEnv = process.env,
  policy: BackupTargetPolicy = {},
): boolean {
  if (typeof target !== "string" || target.length === 0) return false;
  if (!path.win32.isAbsolute(target)) return false;
  const normalized = normalize(target);
  if (isForbiddenBackupTarget(normalized, env, policy)) return false;

  if (isExplicitlyAllowed(normalized, policy)) return true;
  if (managedTargets(env).some((managed) => normalize(managed) === normalized)) return true;
  if (isNamedStremioShortcut(normalized, env)) return true;
  return (policy.allowedRoots ?? []).some((root) =>
    isInsideDirectory(normalized, root),
  );
}

export async function canonicalPath(value: string): Promise<string> {
  // Windows can expose the same location as an 8.3 short path (RUNNER~1) or a
  // long path (runneradmin). realpath() returns the long form, so allowlist
  // entries must be canonicalised before the post-realpath comparison.
  try {
    return await realpath(value);
  } catch {
    return path.resolve(value);
  }
}

export async function canonicalPolicy(policy: BackupTargetPolicy): Promise<BackupTargetPolicy> {
  const [allowedRoots, allowedTargets] = await Promise.all([
    Promise.all((policy.allowedRoots ?? []).map(canonicalPath)),
    Promise.all((policy.allowedTargets ?? []).map(canonicalPath)),
  ]);
  return {
    ...(allowedRoots.length > 0 ? { allowedRoots } : {}),
    ...(allowedTargets.length > 0 ? { allowedTargets } : {}),
  };
}

async function assertNoReparseAncestors(start: string): Promise<void> {
  let current = path.resolve(start);
  for (;;) {
    let info;
    try {
      info = await lstat(current);
    } catch {
      return;
    }
    if (info.isSymbolicLink()) {
      throw new Error(`Refusing target through a symlink or junction: ${current}`);
    }
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

/**
 * Authoritative pre-write check. Resolves junctions and rejects symlinks,
 * hardlinks, non-files and any path outside the managed-target allowlist.
 */
export async function resolveSafeBackupTarget(
  target: string,
  env: NodeJS.ProcessEnv = process.env,
  policy: BackupTargetPolicy & ResolveSafeTargetOptions = {},
): Promise<string> {
  const canonical = await canonicalPolicy(policy);
  const candidate = await canonicalPath(target);
  if (!isSafeBackupTarget(candidate, env, canonical)) {
    throw new Error(`Refusing to back up or restore a forbidden path: ${target}`);
  }
  const absolute = path.resolve(target);
  await assertNoReparseAncestors(path.dirname(absolute));

  let info;
  try {
    info = await lstat(absolute);
  } catch {
    if (!policy.allowMissing) throw new Error(`Backup target does not exist: ${target}`);
    return absolute;
  }
  if (info.isSymbolicLink()) throw new Error(`Refusing symlink backup target: ${target}`);
  if (!info.isFile()) throw new Error(`Backup target is not a file: ${target}`);
  if (info.nlink > 1) throw new Error(`Refusing hardlink backup target: ${target}`);

  const resolved = await realpath(absolute);
  if (!isSafeBackupTarget(resolved, env, canonical)) {
    throw new Error(`Resolved target is outside the allowlist: ${resolved}`);
  }
  return path.resolve(resolved);
}
