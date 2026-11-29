import {
  fail,
  ok,
  readState,
  writeState,
  type OperationResult,
} from "@stremiox/core";
import { checkThemeCompatibility } from "./compatibility.js";
import { isSafeThemeId } from "./manifest.js";
import {
  assertSafePackageFile,
  getThemeDirectory,
  hashSafeFile,
  readSafeTextFile,
  readThemeContext,
} from "./paths.js";
import { installedThemeMap, loadInstalledTheme, loadInstalledThemes } from "./registry.js";
import { resolveThemeOrder } from "./manage.js";
import {
  MAX_THEME_CSS_BYTES,
  type ThemeCompositionResult,
  type ThemeManifest,
} from "./types.js";

const BLOCKED_CSS_URL = 'url("about:invalid#stremiox-blocked")';
const NETWORK_SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:|^\/\//;

function normalizeCssUrl(raw: string): string {
  const value = raw.trim()
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/\\(.)/g, "$1")
    .replace(/^['"]|['"]$/g, "")
    .trim();
  if (value === "" || value.startsWith("#") || /^data:/i.test(value)) return value;
  return NETWORK_SCHEME_PATTERN.test(value) ? "__network__" : value;
}

/**
 * Best-effort CSS hardening for composed stylesheets.
 *
 * `@import` rules are dropped and `url()` values that can trigger a network
 * request are replaced with an inert `about:invalid` URL. Local data URIs,
 * fragments and relative URLs are preserved, and the order of the remaining
 * rules is unchanged.
 *
 * Limitation: CSS is not a full grammar here. Exotic escape sequences,
 * vendor-specific properties that fetch resources, or future at-rules are not
 * exhaustively analysed; this is defence in depth, not a complete CSS sandbox.
 */
export function sanitizeCss(css: string): string {
  let output = "";
  let index = 0;
  while (index < css.length) {
    if (css.startsWith("/*", index)) {
      const end = css.indexOf("*/", index + 2);
      const stop = end < 0 ? css.length : end + 2;
      output += css.slice(index, stop);
      index = stop;
      continue;
    }
    const quote = css[index];
    if (quote === '"' || quote === "'") {
      let cursor = index + 1;
      while (cursor < css.length) {
        if (css[cursor] === "\\") {
          cursor += 2;
          continue;
        }
        if (css[cursor] === quote) {
          cursor += 1;
          break;
        }
        cursor += 1;
      }
      output += css.slice(index, cursor);
      index = cursor;
      continue;
    }
    if (/^@import\b/i.test(css.slice(index, index + 8))) {
      let cursor = index + 8;
      while (cursor < css.length && css[cursor] !== ";" && css[cursor] !== "}") {
        if (css[cursor] === "\\") cursor += 1;
        cursor += 1;
      }
      output += "/* blocked @import */";
      if (css[cursor] === ";") output += ";";
      index = cursor < css.length ? cursor + 1 : cursor;
      continue;
    }
    if (/^url\(\s*/i.test(css.slice(index, index + 5))) {
      let cursor = index + 4;
      while (css[cursor] === " " || css[cursor] === "\t" || css[cursor] === "\n") cursor += 1;
      const opening = css[cursor];
      let raw = "";
      if (opening === '"' || opening === "'") {
        cursor += 1;
        while (cursor < css.length) {
          if (css[cursor] === "\\") {
            raw += css.slice(cursor, cursor + 2);
            cursor += 2;
            continue;
          }
          if (css[cursor] === opening) {
            cursor += 1;
            break;
          }
          raw += css[cursor];
          cursor += 1;
        }
      } else {
        while (cursor < css.length && css[cursor] !== ")") {
          raw += css[cursor];
          cursor += 1;
        }
      }
      while (cursor < css.length && css[cursor] !== ")") cursor += 1;
      if (css[cursor] === ")") cursor += 1;
      output += normalizeCssUrl(raw) === "__network__" ? BLOCKED_CSS_URL : css.slice(index, cursor);
      index = cursor;
      continue;
    }
    output += css[index];
    index += 1;
  }
  return output;
}

interface ValidatedThemeCss {
  contents: string[];
  bytes: number;
  issues: string[];
}

async function validateThemeCss(
  id: string,
  manifest: ThemeManifest,
  env: NodeJS.ProcessEnv,
): Promise<ValidatedThemeCss> {
  const root = getThemeDirectory(id, env);
  const contents: string[] = [];
  const issues: string[] = [];
  let bytes = 0;
  for (const relativePath of manifest.files.css) {
    const label = `${id}/${relativePath}`;
    try {
      const safe = await assertSafePackageFile(root, relativePath, label);
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashSafeFile(safe.path, label)) !== expected) {
        issues.push(`integrity mismatch: ${label}`);
        break;
      }
      const text = await readSafeTextFile(safe.path, label);
      bytes += Buffer.byteLength(text, "utf8");
      contents.push(sanitizeCss(text));
    } catch (error) {
      issues.push(`unsafe or unreadable ${label}: ${error instanceof Error ? error.message : String(error)}`);
      break;
    }
  }
  return { contents, bytes, issues };
}

/** Read-only, integrity-checked CSS preview for one installed theme. */
export async function getThemePreview(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<{ id: string; css: string; files: string[] }>> {
  if (!isSafeThemeId(id)) return fail("cancelled", `Invalid theme id: ${id}`);
  const entry = await loadInstalledTheme(id, env);
  if (!entry.manifest) {
    return fail("cancelled", entry.issues.join("; ") || `Theme '${id}' is not installed`);
  }
  const validated = await validateThemeCss(id, entry.manifest, env);
  if (validated.issues.length > 0) {
    return fail("incompatible", validated.issues.join("; "));
  }
  if (validated.bytes > MAX_THEME_CSS_BYTES) {
    return fail("incompatible", `Theme CSS exceeds ${MAX_THEME_CSS_BYTES} bytes`);
  }
  return ok({
    id,
    css: validated.contents.join("\n"),
    files: [...entry.manifest.files.css],
  }, `Preview ready for theme '${id}'`);
}

function addDependents(
  invalid: Set<string>,
  requested: readonly string[],
  manifests: ReadonlyMap<string, ThemeManifest>,
  issues: string[],
): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of requested) {
      if (invalid.has(id)) continue;
      const manifest = manifests.get(id);
      const missing = manifest?.requires.find((dependency) => invalid.has(dependency));
      if (missing === undefined) continue;
      invalid.add(id);
      issues.push(`skipped theme '${id}': requires unavailable theme '${missing}'`);
      changed = true;
    }
  }
}

export async function composeEnabledThemeCss(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ThemeCompositionResult> {
  const empty: ThemeCompositionResult = { css: "", themeIds: [], issues: [] };
  const state = await readState(env);
  const requested = Array.isArray(state.enabledThemes)
    ? [...new Set(state.enabledThemes.filter((id): id is string => typeof id === "string"))]
    : [];
  if (requested.length === 0) return empty;

  const [context, entries] = await Promise.all([readThemeContext(env), loadInstalledThemes(env)]);
  const manifests = installedThemeMap(entries);
  const issues: string[] = [];
  const invalid = new Set<string>();

  for (const id of requested) {
    if (manifests.has(id)) continue;
    invalid.add(id);
    issues.push(`skipped theme '${id}': missing or invalid manifest`);
  }
  addDependents(invalid, requested, manifests, issues);

  for (const id of requested) {
    const manifest = manifests.get(id);
    if (!manifest || invalid.has(id)) continue;
    const compatibility = checkThemeCompatibility(manifest, context);
    if (!compatibility.compatible) {
      issues.push(`skipped theme '${id}': ${compatibility.issues.join("; ")}`);
      invalid.add(id);
    }
  }
  addDependents(invalid, requested, manifests, issues);

  let candidates = requested.filter((id) => !invalid.has(id));
  let order: string[] = [];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const resolved = resolveThemeOrder(candidates, manifests);
    if (resolved.issues.length === 0) {
      order = resolved.order;
      break;
    }
    issues.push(...resolved.issues);
    const bad = new Set(
      candidates.filter((id) => resolved.issues.some((issue) => issue.includes(id))),
    );
    if (bad.size === 0) break;
    for (const id of bad) invalid.add(id);
    candidates = candidates.filter((id) => !bad.has(id));
  }

  const validated = new Map<string, ValidatedThemeCss>();
  let totalBytes = 0;
  for (const id of order) {
    const manifest = manifests.get(id);
    if (!manifest) continue;
    const result = await validateThemeCss(id, manifest, env);
    if (result.issues.length > 0) {
      issues.push(...result.issues);
      invalid.add(id);
      addDependents(invalid, order, manifests, issues);
      continue;
    }
    if (totalBytes + result.bytes > MAX_THEME_CSS_BYTES) {
      issues.push(`skipped theme '${id}': enabled themes exceed ${MAX_THEME_CSS_BYTES} bytes of CSS`);
      invalid.add(id);
      addDependents(invalid, order, manifests, issues);
      continue;
    }
    totalBytes += result.bytes;
    validated.set(id, result);
  }

  const kept = order.filter((id) => validated.has(id));
  if (invalid.size > 0) {
    const nextEnabled = requested.filter((id) => !invalid.has(id));
    const written = await writeState({ ...state, enabledThemes: nextEnabled }, env);
    if (written.status !== "ok") issues.push(`could not auto-disable invalid themes: ${written.message}`);
  }

  let css = "";
  for (const id of kept) {
    const manifest = manifests.get(id);
    const result = validated.get(id);
    if (!manifest || !result) continue;
    result.contents.forEach((contents, index) => {
      css += `\n/* theme: ${id}@${manifest.version} · ${manifest.files.css[index]} */\n${contents}\n`;
    });
  }
  return { css, themeIds: kept, issues };
}
