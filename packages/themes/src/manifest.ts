import path from "node:path";
import { parseVersion, parseVersionRange } from "@stremiox/core";
import {
  THEME_SCHEMA_VERSION,
  type ThemeManifest,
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

export class ThemeManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ThemeManifestError";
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

export function isSafeThemeId(value: string): boolean {
  return ID_PATTERN.test(value)
    && !value.endsWith(".")
    && !value.endsWith(" ")
    && !hasReservedSegment(value, ".");
}

export function assertSafeThemeId(value: string, label = "theme id"): string {
  if (!isSafeThemeId(value)) {
    throw new ThemeManifestError(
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
    if (options.required) throw new ThemeManifestError(`${label} is required`);
    return null;
  }
  if (typeof value !== "string") throw new ThemeManifestError(`${label} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    if (options.required) throw new ThemeManifestError(`${label} must not be empty`);
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new ThemeManifestError(`${label} must be at most ${maxLength} characters`);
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
    throw new ThemeManifestError(`${label} must be a non-empty relative path (max 200 chars)`);
  }
  if (value.includes("\\") || value.startsWith("/") || /^[A-Za-z]:/.test(value)) {
    throw new ThemeManifestError(`${label} must use forward slashes and be relative`);
  }
  if (!SAFE_PATH_PATTERN.test(value)) {
    throw new ThemeManifestError(`${label} contains unsupported path characters`);
  }
  if (hasReservedSegment(value, "/")) {
    throw new ThemeManifestError(`${label} uses a reserved Windows file name`);
  }
  return value;
}

/** Unlike readText(), this never trims the value: trailing dots/spaces are rejected. */
function readId(value: unknown, label: string): string {
  if (typeof value !== "string" || value !== value.trim()) {
    throw new ThemeManifestError(`${label} must be an untrimmed lowercase slug`);
  }
  return assertSafeThemeId(value, label);
}

function readPathList(
  value: unknown,
  label: string,
  allowedExtensions: Set<string>,
  options: { required?: boolean } = {},
): string[] {
  if (value === undefined) {
    if (options.required) throw new ThemeManifestError(`${label} is required`);
    return [];
  }
  if (!Array.isArray(value)) throw new ThemeManifestError(`${label} must be an array`);
  const result: string[] = [];
  for (const [index, item] of value.entries()) {
    const relativePath = readRelativePath(item, `${label}[${index}]`);
    const extension = extensionOf(relativePath);
    if (!allowedExtensions.has(extension)) {
      throw new ThemeManifestError(`${label}[${index}] has an unsupported extension: ${extension || "none"}`);
    }
    if (result.includes(relativePath)) {
      throw new ThemeManifestError(`${label} contains duplicate path: ${relativePath}`);
    }
    result.push(relativePath);
  }
  if (options.required && result.length === 0) {
    throw new ThemeManifestError(`${label} must contain at least one file`);
  }
  return result;
}

function readIntegrity(value: unknown, declaredFiles: readonly string[]): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new ThemeManifestError("integrity must be an object");
  const result: Record<string, string> = {};
  for (const [key, hash] of Object.entries(value)) {
    const relativePath = readRelativePath(key, `integrity key '${key}'`);
    if (!declaredFiles.includes(relativePath)) {
      throw new ThemeManifestError(`integrity references an undeclared file: ${relativePath}`);
    }
    if (typeof hash !== "string" || !SHA256_PATTERN.test(hash)) {
      throw new ThemeManifestError(`integrity hash for ${relativePath} must be a SHA-256 hex string`);
    }
    result[relativePath] = hash.toLowerCase();
  }
  return result;
}

export function parseThemeManifest(value: unknown): ThemeManifest {
  if (!isRecord(value)) throw new ThemeManifestError("manifest must be a JSON object");

  const schemaVersion = value.schemaVersion ?? THEME_SCHEMA_VERSION;
  if (schemaVersion !== THEME_SCHEMA_VERSION) {
    throw new ThemeManifestError(`unsupported manifest schemaVersion: ${String(schemaVersion)}`);
  }

  const id = readId(value.id, "id");
  const name = readText(value.name, "name", 120, { required: true }) ?? "";
  const version = readText(value.version, "version", 32, { required: true }) ?? "";
  if (!parseVersion(version)) {
    throw new ThemeManifestError("version must be a stable semantic version (x.y.z)");
  }

  const shellRange = readText(value.stremioShellRange, "stremioShellRange", 120, {
    required: true,
  }) ?? "";
  if (!parseVersionRange(shellRange)) {
    throw new ThemeManifestError("stremioShellRange is not a supported version range");
  }

  const uiBuildText = readText(value.stremioUiBuild, "stremioUiBuild", 64);
  if (uiBuildText !== null && !UI_BUILD_PATTERN.test(uiBuildText)) {
    throw new ThemeManifestError("stremioUiBuild contains unsupported characters");
  }

  if (!isRecord(value.files)) throw new ThemeManifestError("files must be an object");
  const css = readPathList(value.files.css, "files.css", CSS_EXTENSIONS, { required: true });
  const assets = readPathList(value.files.assets, "files.assets", ASSET_EXTENSIONS);
  for (const asset of assets) {
    if (css.includes(asset)) {
      throw new ThemeManifestError(`file is declared as both CSS and asset: ${asset}`);
    }
  }

  const requiresRaw = value.requires ?? [];
  if (!Array.isArray(requiresRaw)) throw new ThemeManifestError("requires must be an array");
  const requires: string[] = [];
  for (const [index, item] of requiresRaw.entries()) {
    const dependency = readId(item, `requires[${index}]`);
    if (dependency === id) throw new ThemeManifestError("a theme cannot require itself");
    if (requires.includes(dependency)) {
      throw new ThemeManifestError(`requires contains duplicate theme: ${dependency}`);
    }
    requires.push(dependency);
  }

  const manifest: ThemeManifest = {
    schemaVersion: THEME_SCHEMA_VERSION,
    id,
    name,
    version,
    author: readText(value.author, "author", 120),
    description: readText(value.description, "description", 500),
    stremioShellRange: shellRange,
    stremioUiBuild: uiBuildText,
    files: { css, assets },
    requires,
    integrity: readIntegrity(value.integrity, [...css, ...assets]),
  };
  return manifest;
}

export function resolveThemeFile(root: string, relativePath: string): string {
  return path.join(root, ...relativePath.split("/"));
}
