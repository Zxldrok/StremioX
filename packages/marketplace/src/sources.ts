import { fail, hashText, ok, type OperationResult } from "@stremiox/core";
import { MarketplaceValidationError } from "./errors.js";
import { failureStatus, recordRejection } from "./install.js";
import { assertSafeSourceUrl } from "./security.js";
import { appendAudit, createAuditEntry, writeSources } from "./state.js";
import {
  MARKETPLACE_SCHEMA_VERSION,
  type CatalogSource,
  type SourcesRefreshResult,
} from "./types.js";
import { loadSources } from "./validation.js";

const OFFLINE_REASON =
  "Remote catalog sources are representable but not fetched in phase 11; no network request was made.";

export async function listSources(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<CatalogSource[]>> {
  try {
    const sources = await loadSources(env);
    return ok(sources.sources, `${sources.sources.length} catalog source(s)`);
  } catch (error) {
    return fail(failureStatus(error), error instanceof Error ? error.message : String(error));
  }
}

export async function addSource(
  name: string,
  url: string,
  options: { env?: NodeJS.ProcessEnv; confirmed?: boolean } = {},
): Promise<OperationResult<CatalogSource>> {
  const env = options.env ?? process.env;
  const digest = await hashText(`sources/add/${name}/${url}`);
  try {
    if (options.confirmed !== true) {
      await recordRejection("sources-add", { env }, {
        id: name,
        digest,
        reason: "sources add requires --confirm",
      });
      return fail("cancelled", "Marketplace sources add requires --confirm");
    }
    const normalizedName = name.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(normalizedName)) {
      throw new MarketplaceValidationError("source name must be a lowercase slug");
    }
    const normalizedUrl = assertSafeSourceUrl(url);
    const sources = await loadSources(env);
    if (sources.sources.some((source) => source.name === normalizedName)) {
      return fail("cancelled", `Source '${normalizedName}' already exists`);
    }
    const source: CatalogSource = {
      name: normalizedName,
      url: normalizedUrl,
      enabled: true,
      addedAt: new Date().toISOString(),
    };
    await writeSources({ version: MARKETPLACE_SCHEMA_VERSION, sources: [...sources.sources, source] }, env);
    await appendAudit(createAuditEntry({
      action: "sources-add",
      source: normalizedUrl,
      digest,
      decision: "accepted",
      id: normalizedName,
      reason: "source recorded only; no fetch performed",
    }), env);
    return ok(source, `Source '${normalizedName}' recorded (offline)`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejection("sources-add", { env }, { id: name, digest, reason: message });
    return fail(failureStatus(error), message);
  }
}

export async function removeSource(
  name: string,
  options: { env?: NodeJS.ProcessEnv; confirmed?: boolean } = {},
): Promise<OperationResult<CatalogSource>> {
  const env = options.env ?? process.env;
  const digest = await hashText(`sources/remove/${name}`);
  try {
    if (options.confirmed !== true) {
      await recordRejection("sources-remove", { env }, {
        id: name,
        digest,
        reason: "sources remove requires --confirm",
      });
      return fail("cancelled", "Marketplace sources remove requires --confirm");
    }
    const sources = await loadSources(env);
    const source = sources.sources.find((item) => item.name === name);
    if (!source) return fail("cancelled", `Source '${name}' does not exist`);
    await writeSources({
      version: MARKETPLACE_SCHEMA_VERSION,
      sources: sources.sources.filter((item) => item.name !== name),
    }, env);
    await appendAudit(createAuditEntry({
      action: "sources-remove",
      source: source.url,
      digest,
      decision: "accepted",
      id: name,
      reason: "source removed from local metadata",
    }), env);
    return ok(source, `Source '${name}' removed`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejection("sources-remove", { env }, { id: name, digest, reason: message });
    return fail(failureStatus(error), message);
  }
}

/** Offline no-op: catalog URLs are never fetched until signed remote catalog support exists. */
export async function refreshSources(
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperationResult<SourcesRefreshResult>> {
  try {
    const sources = await loadSources(env);
    return ok({
      fetched: 0,
      updated: 0,
      offline: true,
      reason: `${OFFLINE_REASON} ${sources.sources.length} source(s) left unchanged.`,
    }, "Sources refresh is an offline no-op");
  } catch (error) {
    return fail(failureStatus(error), error instanceof Error ? error.message : String(error));
  }
}
