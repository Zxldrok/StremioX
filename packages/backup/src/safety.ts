import path from "node:path";
import { getAppDataDirectory, getStremioXHome } from "@stremiox/core";

function normalize(value: string): string {
  return path.win32.resolve(value).toLowerCase();
}

export function isInsideDirectory(target: string, directory: string): boolean {
  const relative = path.win32.relative(normalize(directory), normalize(target));
  return relative.length === 0 || (!relative.startsWith("..") && !path.win32.isAbsolute(relative));
}

export function isForbiddenBackupTarget(
  target: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const stremioUserData = path.join(getAppDataDirectory(env), "stremio");
  const stremioXHome = getStremioXHome(env);
  return isInsideDirectory(target, stremioUserData) || isInsideDirectory(target, stremioXHome);
}

export function isSafeBackupTarget(
  target: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    path.win32.isAbsolute(target) &&
    !isForbiddenBackupTarget(target, env)
  );
}
