import { parseVersion, versionToString } from "@stremiox/core";
import type { DetectionResult } from "@stremiox/detector";
import { MARKETPLACE_SCHEMA_VERSION, type MarketplaceContext } from "./types.js";

/** Converts a read-only detector result into marketplace compatibility context. */
export function contextFromDetection(result: DetectionResult): MarketplaceContext {
  const rawVersion = result.installation?.version ?? null;
  const parsed = rawVersion === null ? undefined : parseVersion(rawVersion);
  return {
    version: MARKETPLACE_SCHEMA_VERSION,
    shellVersion: parsed ? versionToString(parsed) : null,
    uiBuild: null,
    updatedAt: new Date().toISOString(),
  };
}
