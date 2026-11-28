import path from "node:path";
import { ensureDirectory, getStremioXHome, readJsonFile } from "@stremiox/core";
import type { OverlayStateFile } from "./types.js";

export function getOverlayHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "overlay");
}

export function getOverlayCacheDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getOverlayHome(env), "cache");
}

export function getOverlayStatePath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getOverlayHome(env), "overlay-state.json");
}

export function getOverlayLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "logs", "overlay.log");
}

export function getCustomCssPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getOverlayHome(env), "custom.css");
}

export function getCustomJsPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getOverlayHome(env), "custom.js");
}

export async function writeOverlayState(
  state: OverlayStateFile,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await ensureDirectory(getOverlayHome(env));
  const { atomicWriteJson } = await import("@stremiox/core");
  await atomicWriteJson(getOverlayStatePath(env), state);
}

export async function readOverlayState(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OverlayStateFile | undefined> {
  const target = getOverlayStatePath(env);
  try {
    const parsed = await readJsonFile<Partial<OverlayStateFile>>(target);
    if (parsed.version !== 1 || typeof parsed.port !== "number" || typeof parsed.token !== "string") {
      return undefined;
    }
    return {
      version: 1,
      port: parsed.port,
      token: parsed.token,
      startedAt: parsed.startedAt ?? "",
      pid: parsed.pid ?? 0,
      sourceUrl: parsed.sourceUrl ?? "",
      uiBuild: parsed.uiBuild ?? "",
      backendPort: parsed.backendPort ?? null,
    };
  } catch {
    return undefined;
  }
}

export async function clearOverlayState(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const { rm } = await import("node:fs/promises");
  await rm(getOverlayStatePath(env), { force: true });
}
