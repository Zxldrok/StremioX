import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { isFile, readTextFile } from "@stremiox/core";
import {
  addDefaultSources,
  browseCatalog,
  getDefaultSources,
  getMarketplaceStoragePaths,
  getRemoteSnapshotsPath,
  getSourcesPath,
  listSources,
  refreshSources,
  removeSource,
  type MarketplaceFetcher,
} from "../src/index.js";
import { cleanup, envFor, makeRoot, readAudit } from "./helpers.js";

const COMMUNITY_CATALOG = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..", "..", "..", "marketplace", "community", "catalog.json",
);

function communityFetcher(): MarketplaceFetcher {
  const url = getDefaultSources()[0]?.url;
  assert.ok(url, "the built-in community source must be available");
  return async (requested) => {
    if (requested !== url) throw new Error(`unfetched URL in test fixture: ${requested}`);
    return {
      status: 200,
      body: new Uint8Array(await readFile(COMMUNITY_CATALOG)),
      contentType: "application/json",
    };
  };
}

test("add, refresh and browse persist the signed 13-package catalog across independent reads", async () => {
  const root = await makeRoot("stremiox-market-persistence-");
  const env = envFor(root);
  try {
    const paths = getMarketplaceStoragePaths(env);
    assert.equal(paths.sources, getSourcesPath(env));
    assert.match(paths.sources, /[\\/]appdata[\\/]StremioX[\\/]marketplace[\\/]catalogs[\\/]sources\.json$/);
    assert.ok(!JSON.stringify(paths).includes("PRIVATE KEY"), "path diagnostics must not expose key material");

    const added = await addDefaultSources({ env, confirmed: true });
    assert.equal(added.status, "ok", added.message);
    assert.equal(added.data?.length, 1);
    const sourcesAfterAdd = await readTextFile(paths.sources);

    const listedAfterAdd = await listSources(env);
    assert.equal(listedAfterAdd.status, "ok");
    assert.equal(listedAfterAdd.data?.length, 1);

    const refreshed = await refreshSources(env, { fetcher: communityFetcher() });
    assert.equal(refreshed.status, "ok", refreshed.message);
    assert.equal(refreshed.data?.fetched, 1);
    assert.equal(refreshed.data?.updated, 1);
    assert.match(refreshed.data?.reason ?? "", /1 source\(s\) verified, 1 snapshot\(s\) updated/);

    const sourcesAfterRefresh = await readTextFile(paths.sources);
    assert.equal(sourcesAfterRefresh, sourcesAfterAdd, "refresh must never rewrite sources.json");

    const listedAfterRefresh = await listSources(env);
    assert.equal(listedAfterRefresh.data?.length, 1, "a refresh must not make a registered source disappear");

    const browse = await browseCatalog({ env, scope: "all" });
    assert.equal(browse.status, "ok", browse.message);
    assert.equal(browse.data?.length, 13);
    assert.equal(browse.message, "13 catalog package(s)");

    const remote = await browseCatalog({ env, scope: "remote" });
    assert.equal(remote.data?.length, 13);

    // A later call is a separate read of the same state files, equivalent to a
    // new CLI process with the same APPDATA.
    const listedAgain = await listSources(env);
    assert.deepEqual(listedAgain.data?.map((source) => source.name), ["community"]);
    const browseAgain = await browseCatalog({ env, scope: "all" });
    assert.equal(browseAgain.data?.length, 13);

    const entries = await readAudit(env);
    const actions = entries.map((line) => JSON.parse(line).action);
    assert.ok(actions.includes("sources-add"));
    assert.ok(actions.includes("sources-refresh"));
    assert.ok(!actions.includes("sources-remove"), "no source was removed during add/refresh/browse");
  } finally {
    await cleanup(root);
  }
});

test("source writes fail explicitly when the state file cannot be replaced", async () => {
  const root = await makeRoot("stremiox-market-write-failure-");
  const env = envFor(root);
  try {
    await mkdir(getSourcesPath(env), { recursive: true });
    const result = await addDefaultSources({ env, confirmed: true });
    assert.notEqual(result.status, "ok");
    assert.match(result.message, /EISDIR|EEXIST|ENOTEMPTY|directory/i);
    const listed = await listSources(env);
    assert.notEqual(listed.status, "ok", "an unreadable state file must not look like an empty source list");
    const entries = await readAudit(env);
    assert.ok(entries.some((line) => JSON.parse(line).decision === "rejected"));
  } finally {
    await cleanup(root);
  }
});

test("refresh writes no snapshot when the source list changes mid-refresh", async () => {
  const root = await makeRoot("stremiox-market-refresh-guard-");
  const env = envFor(root);
  try {
    assert.equal((await addDefaultSources({ env, confirmed: true })).status, "ok");
    const fetcher: MarketplaceFetcher = async () => {
      const removed = await removeSource("community", { env, confirmed: true });
      assert.equal(removed.status, "ok", removed.message);
      return {
        status: 200,
        body: new Uint8Array(await readFile(COMMUNITY_CATALOG)),
        contentType: "application/json",
      };
    };

    const result = await refreshSources(env, { fetcher });
    assert.equal(result.status, "error");
    assert.match(result.message, /Source list changed during refresh/);
    assert.equal(
      await isFile(getRemoteSnapshotsPath(env)),
      false,
      "a concurrent removal must not leave a verified snapshot behind",
    );
    assert.equal((await listSources(env)).data?.length, 0);

    const actions = (await readAudit(env)).map((line) => JSON.parse(line).action);
    assert.ok(actions.includes("sources-remove"), "the explicit removal is still audited");
    assert.ok(!actions.includes("sources-refresh"), "the aborted refresh must not be audited as accepted");
  } finally {
    await cleanup(root);
  }
});

test("concurrent default-source registration remains idempotent", async () => {
  const root = await makeRoot("stremiox-market-concurrent-");
  const env = envFor(root);
  try {
    const results = await Promise.all([
      addDefaultSources({ env, confirmed: true }),
      addDefaultSources({ env, confirmed: true }),
    ]);
    assert.ok(results.every((result) => result.status === "ok"));
    const listed = await listSources(env);
    assert.deepEqual(listed.data?.map((source) => source.name), ["community"]);
  } finally {
    await cleanup(root);
  }
});
