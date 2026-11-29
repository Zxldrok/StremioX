import { detectShellRuntime, type ShellFetcher } from "@stremiox/detector";
import type { DetectionResult } from "@stremiox/detector";
import { MARKETPLACE_SCHEMA_VERSION, type MarketplaceContext } from "./types.js";

/**
 * Converts a read-only detector result into marketplace compatibility context.
 * The Desktop executable version is deliberately not reused as the shell version:
 * the shell version comes from the served shell bundle, while Desktop 4.4.181 and
 * the short UI build id are separate facts.
 */
export async function contextFromDetection(
  result: DetectionResult,
  options: { fetcher?: ShellFetcher; allowHttp?: boolean } = {},
): Promise<MarketplaceContext> {
  const runtime = await detectShellRuntime({
    ...(result.installation?.shellSourceUrl ? { sourceUrl: result.installation.shellSourceUrl } : {}),
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(options.allowHttp === undefined ? {} : { allowHttp: options.allowHttp }),
  });
  return {
    version: MARKETPLACE_SCHEMA_VERSION,
    shellVersion: runtime.shellVersion,
    uiBuild: runtime.uiBuild,
    updatedAt: new Date().toISOString(),
  };
}
