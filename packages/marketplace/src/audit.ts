import { fail, ok, type OperationResult } from "@stremiox/core";
import { failureStatus } from "./install.js";
import { loadSnapshots } from "./remote.js";
import { assertSafeSourceUrl } from "./security.js";
import {
  type CatalogSource,
  type RemoteCatalogSnapshot,
  type SourceAuditEntry,
  type SourceAuditStatus,
  type SourcesAuditResult,
} from "./types.js";
import { loadCatalog, loadSources } from "./validation.js";

function auditSource(
  source: CatalogSource,
  snapshot: RemoteCatalogSnapshot | undefined,
): SourceAuditEntry {
  const findings: string[] = [];
  const keyIds = Object.keys(source.publicKeys).sort();
  try {
    assertSafeSourceUrl(source.url, `source ${source.name}`);
  } catch {
    findings.push("URL is not an allowed HTTPS source");
  }
  if (keyIds.length === 0) findings.push("no pinned Ed25519 public key");
  if (source.minSignatures < 1 || source.minSignatures > keyIds.length) {
    findings.push("signature threshold does not match the pinned keys");
  }
  if (!source.enabled) findings.push("source is disabled");

  const status: SourceAuditStatus = !source.enabled
    ? "disabled"
    : findings.length > 0
      ? "attention"
      : "healthy";
  return {
    name: source.name,
    url: source.url,
    label: source.label ?? null,
    homepage: source.homepage ?? null,
    trust: source.trust,
    enabled: source.enabled,
    keyIds,
    minSignatures: source.minSignatures,
    priority: source.priority,
    cachedAt: snapshot?.fetchedAt ?? null,
    signedEntries: snapshot?.catalog.entries.length ?? 0,
    envelopeDigest: snapshot?.envelopeDigest ?? null,
    findings,
    status,
  };
}

/**
 * Read-only provenance summary for every registered source. It never fetches
 * catalogs, never writes state and never returns key material or tokens.
 */
export async function auditSources(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<SourcesAuditResult>> {
  try {
    const [sourcesFile, snapshotsFile] = await Promise.all([
      loadSources(env),
      loadSnapshots(env),
    ]);
    let localCatalogAvailable = true;
    try {
      await loadCatalog(env);
    } catch {
      localCatalogAvailable = false;
    }
    const snapshots = new Map(
      snapshotsFile.snapshots.map((snapshot) => [snapshot.source, snapshot]),
    );
    const sources = sourcesFile.sources
      .map((source) => auditSource(source, snapshots.get(source.name)))
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    const summary = {
      total: sources.length,
      healthy: sources.filter((source) => source.status === "healthy").length,
      attention: sources.filter((source) => source.status === "attention").length,
      disabled: sources.filter((source) => source.status === "disabled").length,
      cached: sources.filter((source) => source.cachedAt !== null).length,
    };
    const attention = summary.attention > 0 || !localCatalogAvailable;
    const message = sources.length === 0
      ? localCatalogAvailable
        ? "No remote sources registered; the local catalog remains in use."
        : "No remote sources and no local catalog are available."
      : `${summary.healthy} healthy, ${summary.attention} needing attention, ${summary.disabled} disabled source(s).`;
    return ok({
      generatedAt: new Date().toISOString(),
      status: attention ? "attention" : "ok",
      localCatalogAvailable,
      sources,
      summary,
      message,
    }, message);
  } catch (error) {
    return fail(failureStatus(error), error instanceof Error ? error.message : String(error));
  }
}
