import {
  hashFile,
  readState,
  readTextFile,
} from "@stremiox/core";
import { checkThemeCompatibility } from "./compatibility.js";
import { resolveThemeFile } from "./manifest.js";
import { getThemeDirectory, readThemeContext } from "./paths.js";
import { installedThemeMap, loadInstalledThemes } from "./registry.js";
import { resolveThemeOrder } from "./manage.js";
import {
  MAX_THEME_CSS_BYTES,
  type ThemeCompositionResult,
} from "./types.js";

export async function composeEnabledThemeCss(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ThemeCompositionResult> {
  const empty: ThemeCompositionResult = { css: "", themeIds: [], issues: [] };
  const state = await readState(env);
  const requested = Array.isArray(state.enabledThemes)
    ? state.enabledThemes.filter((id): id is string => typeof id === "string")
    : [];
  if (requested.length === 0) return empty;

  const [context, entries] = await Promise.all([readThemeContext(env), loadInstalledThemes(env)]);
  const manifests = installedThemeMap(entries);
  const resolved = resolveThemeOrder(requested, manifests);
  if (resolved.issues.length > 0) return { ...empty, issues: resolved.issues };

  const compatibilityIssues = resolved.order.flatMap((id) => {
    const manifest = manifests.get(id);
    return manifest ? checkThemeCompatibility(manifest, context).issues : [];
  });
  if (compatibilityIssues.length > 0) return { ...empty, issues: compatibilityIssues };

  let css = "";
  let totalBytes = 0;
  const issues: string[] = [];

  for (const id of resolved.order) {
    const manifest = manifests.get(id);
    if (!manifest) {
      issues.push(`missing theme manifest: ${id}`);
      continue;
    }
    const root = getThemeDirectory(id, env);
    for (const relativePath of manifest.files.css) {
      const target = resolveThemeFile(root, relativePath);
      let contents: string;
      try {
        contents = await readTextFile(target);
      } catch (error) {
        issues.push(`could not read ${id}/${relativePath}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      totalBytes += Buffer.byteLength(contents, "utf8");
      if (totalBytes > MAX_THEME_CSS_BYTES) {
        issues.push(`enabled themes exceed ${MAX_THEME_CSS_BYTES} bytes of CSS`);
        break;
      }
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashFile(target)) !== expected) {
        issues.push(`integrity mismatch: ${id}/${relativePath}`);
        break;
      }
      css += `\n/* theme: ${id}@${manifest.version} · ${relativePath} */\n${contents}\n`;
    }
  }

  if (issues.length > 0) return { ...empty, issues };
  return { css, themeIds: resolved.order, issues: [] };
}
