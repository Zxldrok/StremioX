import os from "node:os";
import path from "node:path";

export function getAppDataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  if (env.APPDATA && env.APPDATA.length > 0) return env.APPDATA;
  return path.join(os.homedir(), "AppData", "Roaming");
}

export function getLocalAppDataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  if (env.LOCALAPPDATA && env.LOCALAPPDATA.length > 0) return env.LOCALAPPDATA;
  return path.join(os.homedir(), "AppData", "Local");
}

export function getStremioXHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getAppDataDirectory(env), "StremioX");
}

export function getStremioXSubpath(
  ...segments: string[]
): (env?: NodeJS.ProcessEnv) => string {
  return (env: NodeJS.ProcessEnv = process.env) =>
    path.join(getStremioXHome(env), ...segments);
}
