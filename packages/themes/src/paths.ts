import path from "node:path";
import { getStremioXHome, readJsonFile } from "@stremiox/core";
import type { ThemeCompatibilityContext } from "./types.js";

export function getThemesHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "themes");
}

export function getThemeDirectory(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getThemesHome(env), id);
}

export function getThemeManifestPath(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getThemeDirectory(id, env), "manifest.json");
}

export function getThemeStagingDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getThemesHome(env), ".staging");
}

export function getThemeTrashDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getThemesHome(env), ".trash");
}

export function getThemeContextPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getThemesHome(env), "context.json");
}

export async function readThemeContext(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ThemeCompatibilityContext | undefined> {
  try {
    const parsed = await readJsonFile<Partial<ThemeCompatibilityContext>>(
      getThemeContextPath(env),
    );
    if (parsed.version !== 1) return undefined;
    if (
      parsed.shellVersion !== null &&
      typeof parsed.shellVersion !== "string"
    ) {
      return undefined;
    }
    if (parsed.uiBuild !== null && typeof parsed.uiBuild !== "string") {
      return undefined;
    }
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
