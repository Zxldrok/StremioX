import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { MarketplaceValidationError } from "./errors.js";
import { getMarketplaceHome } from "./paths.js";
import type { MarketplaceEntry } from "./types.js";

const SAFE_RELATIVE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@-]*(?:\/[A-Za-z0-9][A-Za-z0-9._@-]*)*$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const RESERVED_NAMES = new Set([
  "CON", "PRN", "AUX", "NUL",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);

function isReservedName(value: string): boolean {
  return RESERVED_NAMES.has(value.split(".")[0]?.toUpperCase() ?? "");
}

/** Accepts POSIX-style relative paths only; no absolute paths, drive letters, '..' or backslashes. */
export function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.length > 300) return false;
  if (value.includes("\\") || value.startsWith("/") || /^[A-Za-z]:/.test(value)) return false;
  if (!SAFE_RELATIVE_PATTERN.test(value)) return false;
  return !value.split("/").some(isReservedName);
}

export function assertSafeRelativePath(value: string, label: string): string {
  if (!isSafeRelativePath(value)) {
    throw new MarketplaceValidationError(`${label} must be a safe relative POSIX path`);
  }
  return value;
}

export function normalizeIntegrityHash(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new MarketplaceValidationError(`${label} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.startsWith("sha256:")) {
    const digest = trimmed.slice("sha256:".length);
    if (!SHA256_PATTERN.test(digest)) {
      throw new MarketplaceValidationError(`${label} has an invalid SHA-256 digest`);
    }
    return digest.toLowerCase();
  }
  if (SHA256_PATTERN.test(trimmed)) return trimmed.toLowerCase();
  throw new MarketplaceValidationError(
    `${label} uses an unsupported or malformed integrity algorithm; only sha256 is accepted`,
  );
}

/** Rejects http (including loopback), file:, data:, and URLs with embedded credentials. */
export function assertSafeSourceUrl(value: string, label = "source URL"): string {
  if (value.length === 0 || value.length > 500 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new MarketplaceValidationError(`${label} is empty, too long or contains control characters`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new MarketplaceValidationError(`${label} is not a valid absolute URL`);
  }
  if (parsed.protocol !== "https:") {
    throw new MarketplaceValidationError(`${label} must use https; remote sources are never fetched in phase 11`);
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new MarketplaceValidationError(`${label} must not contain credentials`);
  }
  if (parsed.hostname.length === 0) {
    throw new MarketplaceValidationError(`${label} must contain a hostname`);
  }
  return parsed.toString();
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative.length === 0 || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** Walks from root to target and rejects any symlink in the chain. */
export async function assertNoSymlinks(root: string, target: string): Promise<void> {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (!isInside(resolvedRoot, resolvedTarget)) {
    throw new MarketplaceValidationError(`path escapes its root: ${target}`);
  }
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (relative.length === 0) return;
  let current = resolvedRoot;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    let info;
    try {
      info = await lstat(current);
    } catch {
      continue; // Missing leaf paths are reported by the caller.
    }
    if (info.isSymbolicLink()) {
      throw new MarketplaceValidationError(`symlinks are not allowed in package paths: ${current}`);
    }
  }
}

/** Verifies that a candidate stays inside root (including after realpath) and contains no symlinks. */
export async function assertRealDirectory(root: string, candidate: string, label: string): Promise<void> {
  if (!isInside(root, candidate)) {
    throw new MarketplaceValidationError(`${label} resolves outside the marketplace root`);
  }
  await assertNoSymlinks(root, candidate);
  const realRoot = await realpath(root).catch(() => path.resolve(root));
  const realCandidate = await realpath(candidate).catch(() => path.resolve(candidate));
  if (!isInside(realRoot, realCandidate)) {
    throw new MarketplaceValidationError(`${label} resolves outside the marketplace root`);
  }
}

/** Resolves and validates the package directory declared by a catalog entry. */
export async function resolveEntryRoot(
  entry: MarketplaceEntry,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const home = getMarketplaceHome(env);
  const expected = path.resolve(home, ...`packages/${entry.kind}/${entry.id}@${entry.version}`.split("/"));

  if (entry.source !== null && entry.localDirectory !== null) {
    throw new MarketplaceValidationError("entry must declare either source or localDirectory, not both");
  }
  if (entry.source === null && entry.localDirectory === null) {
    throw new MarketplaceValidationError("entry must declare source or localDirectory");
  }

  let candidate: string;
  if (entry.source !== null) {
    assertSafeRelativePath(entry.source, "entry source");
    candidate = path.resolve(home, ...entry.source.split("/"));
  } else {
    const declared = entry.localDirectory ?? "";
    if (path.isAbsolute(declared)) {
      // Absolute directories are accepted only when they stay inside the marketplace home.
      if (!isInside(home, declared)) {
        throw new MarketplaceValidationError("absolute package sources outside the marketplace root are rejected");
      }
      candidate = path.resolve(declared);
    } else {
      assertSafeRelativePath(declared, "entry localDirectory");
      candidate = path.resolve(home, ...declared.split("/"));
    }
  }

  await assertRealDirectory(home, candidate, "package source");
  const samePath = process.platform === "win32"
    ? path.resolve(candidate).toLowerCase() === expected.toLowerCase()
    : path.resolve(candidate) === expected;
  if (!samePath) {
    throw new MarketplaceValidationError("package source does not match packages/<kind>/<id>@<version>");
  }
  await assertNoSymlinks(home, expected);
  return expected;
}
