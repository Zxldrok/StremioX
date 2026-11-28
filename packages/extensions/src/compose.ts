import {
  hashFile,
  readState,
  readTextFile,
} from "@stremiox/core";
import { checkExtensionCompatibility } from "./compatibility.js";
import {
  resolveExtensionFile,
  scanExtensionSource,
} from "./manifest.js";
import {
  getExtensionDirectory,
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

export async function composeEnabledExtensions(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExtensionCompositionResult> {
  const empty: ExtensionCompositionResult = { css: "", js: "", extensionIds: [], issues: [] };
  const state = await readState(env);
  const requested = Array.isArray(state.enabledExtensions)
    ? state.enabledExtensions.filter((id): id is string => typeof id === "string")
    : [];
  if (requested.length === 0) return empty;

  const [context, entries] = await Promise.all([
    readExtensionContext(env),
    loadInstalledExtensions(env),
  ]);
  const manifests = installedExtensionMap(entries);
  const resolved = resolveExtensionOrder(requested, manifests);
  if (resolved.issues.length > 0) return { ...empty, issues: resolved.issues };

  const compatibilityIssues = resolved.order.flatMap((id) => {
    const manifest = manifests.get(id);
    return manifest ? checkExtensionCompatibility(manifest, context).issues : [];
  });
  if (compatibilityIssues.length > 0) return { ...empty, issues: compatibilityIssues };

  const issues: string[] = [];
  let css = "";
  let cssBytes = 0;
  const descriptors: ExtensionRuntimeDescriptor[] = [];

  for (const id of resolved.order) {
    const manifest: ExtensionManifest | undefined = manifests.get(id);
    if (!manifest) {
      issues.push(`missing extension manifest: ${id}`);
      continue;
    }
    const root = getExtensionDirectory(id, env);

    for (const relativePath of manifest.files.css) {
      const target = resolveExtensionFile(root, relativePath);
      let contents: string;
      try {
        contents = await readTextFile(target);
      } catch (error) {
        issues.push(
          `could not read ${id}/${relativePath}: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }
      cssBytes += Buffer.byteLength(contents, "utf8");
      if (cssBytes > MAX_EXTENSION_CSS_BYTES) {
        issues.push(`extension CSS exceeds ${MAX_EXTENSION_CSS_BYTES} bytes`);
        break;
      }
      const expected = manifest.integrity[relativePath];
      if (expected && (await hashFile(target)) !== expected) {
        issues.push(`integrity mismatch: ${id}/${relativePath}`);
        break;
      }
      css += `\n/* extension: ${id}@${manifest.version} · ${relativePath} */\n${contents}\n`;
    }

    const entrypoint = resolveExtensionFile(root, manifest.entrypoint);
    let source: string;
    try {
      source = await readTextFile(entrypoint);
    } catch (error) {
      issues.push(
        `could not read ${id}/${manifest.entrypoint}: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    if (Buffer.byteLength(source, "utf8") > MAX_EXTENSION_JS_BYTES) {
      issues.push(`extension entrypoint exceeds ${MAX_EXTENSION_JS_BYTES} bytes: ${id}`);
      continue;
    }
    const expectedSourceHash = manifest.integrity[manifest.entrypoint];
    if (expectedSourceHash && (await hashFile(entrypoint)) !== expectedSourceHash) {
      issues.push(`integrity mismatch: ${id}/${manifest.entrypoint}`);
      continue;
    }
    const sourceIssues = scanExtensionSource(source);
    if (sourceIssues.length > 0) {
      issues.push(`${id}: ${sourceIssues.join("; ")}`);
      continue;
    }
    descriptors.push({
      id,
      name: manifest.name,
      version: manifest.version,
      permissions: manifest.permissions,
      source: Buffer.from(source, "utf8").toString("base64"),
    });
  }

  if (issues.length > 0) return { ...empty, issues };
  return { css, js: buildExtensionRuntime(descriptors), extensionIds: resolved.order, issues: [] };
}
