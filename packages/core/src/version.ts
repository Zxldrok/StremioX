import type { Version } from "./types.js";

/** Single source of truth for the StremioX release version. */
export const STREMIOX_VERSION = "0.4.1";

const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)$/;

export function parseVersion(value: string): Version | undefined {
  const match = VERSION_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return undefined;
  }
  return { major, minor, patch };
}

export function compareVersions(left: Version, right: Version): number {
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  return left.patch - right.patch;
}

export function versionToString(version: Version): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}

export interface VersionRange {
  minimum?: Version;
  maximum?: Version;
}

export function parseVersionRange(value: string): VersionRange | undefined {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "*") return {};

  const rangeMatch = /^(>=)?\s*(v?\d+\.\d+\.\d+)\s*(<=)?\s*(v?\d+\.\d+\.\d+)?$/.exec(
    trimmed,
  );
  if (rangeMatch) {
    const minimumText = rangeMatch[2];
    const maximumText = rangeMatch[4];
    if (minimumText === undefined) return undefined;
    const minimum = parseVersion(minimumText);
    if (!minimum) return undefined;
    const maximum = maximumText === undefined ? undefined : parseVersion(maximumText);
    if (maximumText !== undefined && !maximum) return undefined;
    if (rangeMatch[1] === undefined && maximum === undefined) {
      return { minimum, maximum: minimum };
    }
    const range: VersionRange = {};
    if (rangeMatch[1] !== undefined) range.minimum = minimum;
    if (maximum !== undefined && (rangeMatch[3] === "<=" || rangeMatch[3] === "<")) {
      range.maximum = maximum;
    }
    return range;
  }

  const exact = parseVersion(trimmed);
  return exact ? { minimum: exact, maximum: exact } : undefined;
}

export function satisfiesRange(version: Version, range: VersionRange): boolean {
  if (range.minimum && compareVersions(version, range.minimum) < 0) return false;
  if (range.maximum && compareVersions(version, range.maximum) > 0) return false;
  return true;
}
