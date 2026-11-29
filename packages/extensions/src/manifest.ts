import path from "node:path";
import { parseVersion, parseVersionRange } from "@stremiox/core";
import {
  EXTENSION_PERMISSIONS,
  EXTENSION_SCHEMA_VERSION,
  type ExtensionManifest,
  type ExtensionPermission,
} from "./types.js";

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const UI_BUILD_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const SAFE_PATH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const WINDOWS_RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);
const CSS_EXTENSIONS = new Set([".css"]);
const ASSET_EXTENSIONS = new Set([
  ".gif", ".ico", ".jpeg", ".jpg", ".png", ".svg",
  ".ttf", ".woff", ".woff2",
]);

const FORBIDDEN_SOURCE_PATTERNS: readonly RegExp[] = [
  /\beval\s*\(/i,
  /\bnew\s+Function\s*\(/i,
  /\bFunction\s*\(/,
  /\bimportScripts\s*\(/i,
  /\bfetch\s*\(/i,
  /\bXMLHttpRequest\b/i,
  /\blocalStorage\b/i,
  /\bsessionStorage\b/i,
  /\bindexedDB\b/i,
  /\bdocument\s*\.\s*cookie\b/i,
  /\b(?:parent|top|window)\s*\.\s*(?:document|location)\b/i,
  /\bpostMessage\s*\(/i,
];

export class ExtensionManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtensionManifestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function baseName(relativePath: string): string {
  const segments = relativePath.split("/");
  return segments[segments.length - 1] ?? relativePath;
}

function isReservedName(value: string): boolean {
  const stem = value.split(".")[0]?.toUpperCase() ?? "";
  return WINDOWS_RESERVED_NAMES.has(stem);
}

/** Windows reserved names are checked on *every* segment, not just the last. */
function hasReservedSegment(pathValue: string, separator: string): boolean {
  return pathValue.split(separator).some((segment) => isReservedName(segment));
}

export function isSafeExtensionId(value: string): boolean {
  return ID_PATTERN.test(value)
    && !value.endsWith(".")
    && !value.endsWith(" ")
    && !hasReservedSegment(value, ".");
}

export function assertSafeExtensionId(value: string, label = "extension id"): string {
  if (!isSafeExtensionId(value)) {
    throw new ExtensionManifestError(
      `${label} must be a lowercase slug using letters, digits, '.', '_' or '-' (max 64 chars)`,
    );
  }
  return value;
}

function readText(
  value: unknown,
  label: string,
  maxLength: number,
  options: { required?: boolean } = {},
): string | null {
  if (value === undefined || value === null) {
    if (options.required) throw new ExtensionManifestError(`${label} is required`);
    return null;
  }
  if (typeof value !== "string") throw new ExtensionManifestError(`${label} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    if (options.required) throw new ExtensionManifestError(`${label} must not be empty`);
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new ExtensionManifestError(`${label} must be at most ${maxLength} characters`);
  }
  return trimmed;
}

function extensionOf(relativePath: string): string {
  const name = baseName(relativePath);
  const index = name.lastIndexOf(".");
  return index < 0 ? "" : name.slice(index).toLowerCase();
}

function readRelativePath(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) {
    throw new ExtensionManifestError(`${label} must be a non-empty relative path (max 200 chars)`);
  }
  if (value.includes("\\") || value.startsWith("/") || /^[A-Za-z]:/.test(value)) {
    throw new ExtensionManifestError(`${label} must use forward slashes and be relative`);
  }
  if (!SAFE_PATH_PATTERN.test(value)) {
    throw new ExtensionManifestError(`${label} contains unsupported path characters`);
  }
  if (hasReservedSegment(value, "/")) {
    throw new ExtensionManifestError(`${label} uses a reserved Windows file name`);
  }
  return value;
}

/** Unlike readText(), this never trims the value: trailing dots/spaces are rejected. */
function readId(value: unknown, label: string): string {
  if (typeof value !== "string" || value !== value.trim()) {
    throw new ExtensionManifestError(`${label} must be an untrimmed lowercase slug`);
  }
  return assertSafeExtensionId(value, label);
}

function readPathList(
  value: unknown,
  label: string,
  allowedExtensions: ReadonlySet<string>,
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ExtensionManifestError(`${label} must be an array`);
  const result: string[] = [];
  for (const [index, item] of value.entries()) {
    const relativePath = readRelativePath(item, `${label}[${index}]`);
    if (!allowedExtensions.has(extensionOf(relativePath))) {
      throw new ExtensionManifestError(
        `${label}[${index}] has an unsupported extension: ${extensionOf(relativePath) || "none"}`,
      );
    }
    if (result.includes(relativePath)) {
      throw new ExtensionManifestError(`${label} contains duplicate path: ${relativePath}`);
    }
    result.push(relativePath);
  }
  return result;
}

function readPermissions(value: unknown): ExtensionPermission[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ExtensionManifestError("permissions must be a non-empty array");
  }
  const result: ExtensionPermission[] = [];
  for (const [index, item] of value.entries()) {
    if (typeof item !== "string" || !EXTENSION_PERMISSIONS.includes(item as ExtensionPermission)) {
      throw new ExtensionManifestError(`permissions[${index}] is not an allowed permission`);
    }
    const permission = item as ExtensionPermission;
    if (result.includes(permission)) {
      throw new ExtensionManifestError(`permissions contains duplicate value: ${permission}`);
    }
    result.push(permission);
  }
  return result;
}

function readIntegrity(value: unknown, declaredFiles: readonly string[]): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new ExtensionManifestError("integrity must be an object");
  const result: Record<string, string> = {};
  for (const [key, hash] of Object.entries(value)) {
    const relativePath = readRelativePath(key, `integrity key '${key}'`);
    if (!declaredFiles.includes(relativePath)) {
      throw new ExtensionManifestError(`integrity references an undeclared file: ${relativePath}`);
    }
    if (typeof hash !== "string" || !SHA256_PATTERN.test(hash)) {
      throw new ExtensionManifestError(
        `integrity hash for ${relativePath} must be a SHA-256 hex string`,
      );
    }
    result[relativePath] = hash.toLowerCase();
  }
  return result;
}

export function parseExtensionManifest(value: unknown): ExtensionManifest {
  if (!isRecord(value)) throw new ExtensionManifestError("manifest must be a JSON object");

  const schemaVersion = value.schemaVersion ?? EXTENSION_SCHEMA_VERSION;
  if (schemaVersion !== EXTENSION_SCHEMA_VERSION) {
    throw new ExtensionManifestError(`unsupported manifest schemaVersion: ${String(schemaVersion)}`);
  }

  const id = readId(value.id, "id");
  const name = readText(value.name, "name", 120, { required: true }) ?? "";
  const version = readText(value.version, "version", 32, { required: true }) ?? "";
  if (!parseVersion(version)) {
    throw new ExtensionManifestError("version must be a stable semantic version (x.y.z)");
  }

  const shellRange = readText(value.stremioShellRange, "stremioShellRange", 120, {
    required: true,
  }) ?? "";
  if (!parseVersionRange(shellRange)) {
    throw new ExtensionManifestError("stremioShellRange is not a supported version range");
  }

  const uiBuildText = readText(value.stremioUiBuild, "stremioUiBuild", 64);
  if (uiBuildText !== null && !UI_BUILD_PATTERN.test(uiBuildText)) {
    throw new ExtensionManifestError("stremioUiBuild contains unsupported characters");
  }

  const permissions = readPermissions(value.permissions);
  const entrypoint = readRelativePath(
    readText(value.entrypoint, "entrypoint", 200, { required: true }) ?? "",
    "entrypoint",
  );
  if (extensionOf(entrypoint) !== ".js") {
    throw new ExtensionManifestError("entrypoint must be a .js file");
  }

  if (!isRecord(value.files)) throw new ExtensionManifestError("files must be an object");
  const css = readPathList(value.files.css, "files.css", CSS_EXTENSIONS);
  const assets = readPathList(value.files.assets, "files.assets", ASSET_EXTENSIONS);
  if (css.length > 0 && !permissions.includes("style-css")) {
    throw new ExtensionManifestError("CSS files require the 'style-css' permission");
  }
  for (const asset of assets) {
    if (css.includes(asset) || asset === entrypoint) {
      throw new ExtensionManifestError(`asset is declared twice: ${asset}`);
    }
  }
  if (css.includes(entrypoint)) {
    throw new ExtensionManifestError("entrypoint cannot also be a CSS file");
  }

  const requiresRaw = value.requires ?? [];
  if (!Array.isArray(requiresRaw)) throw new ExtensionManifestError("requires must be an array");
  const requires: string[] = [];
  for (const [index, item] of requiresRaw.entries()) {
    const dependency = readId(item, `requires[${index}]`);
    if (dependency === id) throw new ExtensionManifestError("an extension cannot require itself");
    if (requires.includes(dependency)) {
      throw new ExtensionManifestError(`requires contains duplicate extension: ${dependency}`);
    }
    requires.push(dependency);
  }

  const declaredFiles = [entrypoint, ...css, ...assets];
  return {
    schemaVersion: EXTENSION_SCHEMA_VERSION,
    id,
    name,
    version,
    author: readText(value.author, "author", 120),
    description: readText(value.description, "description", 500),
    stremioShellRange: shellRange,
    stremioUiBuild: uiBuildText,
    permissions,
    entrypoint,
    files: { css, assets },
    requires,
    integrity: readIntegrity(value.integrity, declaredFiles),
  };
}

export function resolveExtensionFile(root: string, relativePath: string): string {
  return path.join(root, ...relativePath.split("/"));
}

export function scanExtensionSource(source: string): string[] {
  const issues: string[] = [];
  for (const pattern of FORBIDDEN_SOURCE_PATTERNS) {
    if (pattern.test(source)) issues.push(`forbidden source construct: ${pattern.source}`);
  }
  return issues;
}
