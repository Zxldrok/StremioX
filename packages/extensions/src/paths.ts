import path from "node:path";
import { getStremioXHome, readJsonFile } from "@stremiox/core";
import type { ExtensionCompatibilityContext } from "./types.js";

export function getExtensionsHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "extensions");
}

export function getExtensionDirectory(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getExtensionsHome(env), id);
}

export function getExtensionManifestPath(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getExtensionDirectory(id, env), "manifest.json");
}

export function getExtensionStagingDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getExtensionsHome(env), ".staging");
}

export function getExtensionTrashDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getExtensionsHome(env), ".trash");
}

export function getExtensionContextPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getExtensionsHome(env), "context.json");
}

export async function readExtensionContext(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExtensionCompatibilityContext | undefined> {
  try {
    const parsed = await readJsonFile<Partial<ExtensionCompatibilityContext>>(
      getExtensionContextPath(env),
    );
    if (parsed.version !== 1) return undefined;
    if (parsed.shellVersion !== null && typeof parsed.shellVersion !== "string") return undefined;
    if (parsed.uiBuild !== null && typeof parsed.uiBuild !== "string") return undefined;
    return {
      version: 1,
      shellVersion: parsed.shellVersion ?? null,
      uiBuild: parsed.uiBuild ?? null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return undefined;
  }
}
