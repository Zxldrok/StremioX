import { readState, writeState } from "@stremiox/core";
import { checkExtensionCompatibility } from "./compatibility.js";
import { scanExtensionSource } from "./manifest.js";
import {
  assertSafePackageFile,
  getExtensionDirectory,
  hashSafeFile,
  readSafeTextFile,
  readExtensionContext,
} from "./paths.js";
import { installedExtensionMap, loadInstalledExtensions } from "./registry.js";
import { resolveExtensionOrder } from "./manage.js";
import { buildExtensionRuntime } from "./runtime.js";
import {
  MAX_EXTENSION_CSS_BYTES,
  MAX_EXTENSION_JS_BYTES,
  type ExtensionCompositionResult,
  type ExtensionManifest,
  type ExtensionRuntimeDescriptor,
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

interface ValidatedExtension {
  css: string[];
  source: string;
  descriptor: ExtensionRuntimeDescriptor;
  cssBytes: number;
}

async function validateExtension(
  id: string,
  manifest: ExtensionManifest,
  env: NodeJS.ProcessEnv,
): Promise<{ value?: ValidatedExtension; issues: string[] }> {
  const root = getExtensionDirectory(id, env);
  const issues: string[] = [];
  const css: string[] = [];
  let cssBytes = 0;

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
      cssBytes += Buffer.byteLength(text, "utf8");
      css.push(sanitizeCss(text));
    } catch (error) {
      issues.push(`unsafe or unreadable ${label}: ${error instanceof Error ? error.message : String(error)}`);
      break;
    }
  }

  let source = "";
  const entryLabel = `${id}/${manifest.entrypoint}`;
  try {
    const safe = await assertSafePackageFile(root, manifest.entrypoint, entryLabel);
    const expected = manifest.integrity[manifest.entrypoint];
    if (expected && (await hashSafeFile(safe.path, entryLabel)) !== expected) {
      issues.push(`integrity mismatch: ${entryLabel}`);
    } else {
      source = await readSafeTextFile(safe.path, entryLabel);
      if (safe.size > MAX_EXTENSION_JS_BYTES) {
        issues.push(`extension entrypoint exceeds ${MAX_EXTENSION_JS_BYTES} bytes: ${id}`);
      }
      issues.push(...scanExtensionSource(source).map((issue) => `${id}: ${issue}`));
    }
  } catch (error) {
    issues.push(`unsafe or unreadable ${entryLabel}: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (cssBytes > MAX_EXTENSION_CSS_BYTES) {
    issues.push(`extension CSS exceeds ${MAX_EXTENSION_CSS_BYTES} bytes: ${id}`);
  }
  if (issues.length > 0) return { issues };
  return {
    value: {
      css,
      source,
      cssBytes,
      descriptor: {
        id,
        name: manifest.name,
        version: manifest.version,
        permissions: manifest.permissions,
        source: Buffer.from(source, "utf8").toString("base64"),
      },
    },
    issues,
  };
}

function addDependents(
  invalid: Set<string>,
  requested: readonly string[],
  manifests: ReadonlyMap<string, ExtensionManifest>,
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
      issues.push(`skipped extension '${id}': requires unavailable extension '${missing}'`);
      changed = true;
    }
  }
}

export async function composeEnabledExtensions(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExtensionCompositionResult> {
  const empty: ExtensionCompositionResult = { css: "", js: "", extensionIds: [], issues: [] };
  const state = await readState(env);
  const requested = Array.isArray(state.enabledExtensions)
    ? [...new Set(state.enabledExtensions.filter((id): id is string => typeof id === "string"))]
    : [];
  if (requested.length === 0) return empty;

  const [context, entries] = await Promise.all([
    readExtensionContext(env),
    loadInstalledExtensions(env),
  ]);
  const manifests = installedExtensionMap(entries);
  const issues: string[] = [];
  const invalid = new Set<string>();

  for (const id of requested) {
    if (manifests.has(id)) continue;
    invalid.add(id);
    issues.push(`skipped extension '${id}': missing or invalid manifest`);
  }
  addDependents(invalid, requested, manifests, issues);

  for (const id of requested) {
    const manifest = manifests.get(id);
    if (!manifest || invalid.has(id)) continue;
    const compatibility = checkExtensionCompatibility(manifest, context);
    if (!compatibility.compatible) {
      issues.push(`skipped extension '${id}': ${compatibility.issues.join("; ")}`);
      invalid.add(id);
    }
  }
  addDependents(invalid, requested, manifests, issues);

  let candidates = requested.filter((id) => !invalid.has(id));
  let order: string[] = [];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const resolved = resolveExtensionOrder(candidates, manifests);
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

  const validated = new Map<string, ValidatedExtension>();
  let totalCssBytes = 0;
  for (const id of order) {
    const manifest = manifests.get(id);
    if (!manifest) continue;
    const result = await validateExtension(id, manifest, env);
    if (!result.value) {
      issues.push(...result.issues);
      invalid.add(id);
      addDependents(invalid, order, manifests, issues);
      continue;
    }
    if (totalCssBytes + result.value.cssBytes > MAX_EXTENSION_CSS_BYTES) {
      issues.push(`skipped extension '${id}': extension CSS exceeds ${MAX_EXTENSION_CSS_BYTES} bytes`);
      invalid.add(id);
      addDependents(invalid, order, manifests, issues);
      continue;
    }
    totalCssBytes += result.value.cssBytes;
    validated.set(id, result.value);
  }

  const kept = order.filter((id) => validated.has(id));
  if (invalid.size > 0) {
    const nextEnabled = requested.filter((id) => !invalid.has(id));
    const written = await writeState({ ...state, enabledExtensions: nextEnabled }, env);
    if (written.status !== "ok") issues.push(`could not auto-disable invalid extensions: ${written.message}`);
  }

  let css = "";
  for (const id of kept) {
    const manifest = manifests.get(id);
    const result = validated.get(id);
    if (!manifest || !result) continue;
    result.css.forEach((contents, index) => {
      css += `\n/* extension: ${id}@${manifest.version} · ${manifest.files.css[index]} */\n${contents}\n`;
    });
  }
  const descriptors = kept.flatMap((id) => {
    const result = validated.get(id);
    return result ? [result.descriptor] : [];
  });
  return { css, js: buildExtensionRuntime(descriptors), extensionIds: kept, issues };
}
