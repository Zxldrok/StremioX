import assert from "node:assert/strict";
import { readJsonFile, readTextFile } from "@stremiox/core";
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  addDefaultSources,
  addSource,
  browseCatalog,
  canonicalBytes,
  checkForUpdate,
  ensurePackageFiles,
  getDefaultSources,
  getMarketplaceOverview,
  getPackageDirectory,
  getRemoteSnapshotsPath,
  installFromCatalog,
  listSources,
  refreshSources,
  removeSource,
  updateFromCatalog,
  validatePackage,
  verifyRemoteCatalog,
  MarketplaceValidationError,
  REMOTE_CATALOG_KIND,
  REMOTE_CATALOG_SCHEMA_VERSION,
  REMOTE_SIGNATURE_ALGORITHM,
  type CatalogSource,
  type LocalCatalog,
  type MarketplaceEntry,
  type MarketplaceFetcher,
  type MarketplaceFetchResponse,
} from "../src/index.js";
import {
  cleanup,
  envFor,
  fixtureShellFetcher,
  makeRoot,
  readAudit,
  readRegistry,
  writeCatalog,
  writeContext,
  writeFixture,
} from "./helpers.js";

interface TestKey {
  keyId: string;
  publicKey: string;
  privateKey: KeyObject;
}

function createKey(keyId: string): TestKey {
  const pair = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { keyId, publicKey: pair.publicKey, privateKey: pair.privateKey };
}

function signCatalog(catalog: LocalCatalog, keys: readonly TestKey[]): unknown {
  const payload = {
    kind: REMOTE_CATALOG_KIND,
    schemaVersion: REMOTE_CATALOG_SCHEMA_VERSION,
    catalog,
  };
  return {
    ...payload,
    signatures: keys.map((key) => ({
      keyId: key.keyId,
      algorithm: REMOTE_SIGNATURE_ALGORITHM,
      value: sign(null, canonicalBytes(payload), key.privateKey).toString("hex"),
    })),
  };
}

function makeCatalog(name: string, entries: readonly MarketplaceEntry[]): LocalCatalog {
  return {
    version: 1,
    name,
    updatedAt: "2026-11-29T00:00:00.000Z",
    entries: [...entries],
  };
}

function makeSource(
  name: string,
  url: string,
  keys: readonly TestKey[],
  options: { trust?: "community" | "verified"; priority?: number; minSignatures?: number } = {},
): CatalogSource {
  return {
    name,
    url,
    enabled: true,
    addedAt: "2026-11-29T00:00:00.000Z",
    trust: options.trust ?? "community",
    publicKeys: Object.fromEntries(keys.map((key) => [key.keyId, key.publicKey])),
    minSignatures: options.minSignatures ?? 1,
    priority: options.priority ?? 0,
  };
}

async function remoteEntryFromFixture(
  fixture: MarketplaceEntry,
  sourceEnv: NodeJS.ProcessEnv,
  baseUrl: string,
): Promise<{ entry: MarketplaceEntry; files: Map<string, Uint8Array> }> {
  const dir = getPackageDirectory(fixture.kind, fixture.id, fixture.version, sourceEnv);
  const relativePaths = [...new Set([...Object.keys(fixture.integrity), "manifest.json"])].sort();
  const integrity: Record<string, string> = {};
  const files: Record<string, string> = {};
  const bodies = new Map<string, Uint8Array>();
  for (const relativePath of relativePaths) {
    const url = `${baseUrl}${relativePath}`;
    const body = new Uint8Array(await readFile(path.resolve(dir, ...relativePath.split("/"))));
    bodies.set(url, body);
    integrity[relativePath] = createHash("sha256").update(body).digest("hex");
    files[relativePath] = url;
  }
  return {
    entry: { ...fixture, trust: "community", integrity, files },
    files: bodies,
  };
}

function jsonResponse(value: unknown): MarketplaceFetchResponse {
  return {
    status: 200,
    body: new Uint8Array(Buffer.from(JSON.stringify(value), "utf8")),
    contentType: "application/json",
  };
}

function fetcherFromMaps(...maps: ReadonlyArray<ReadonlyMap<string, Uint8Array>>): MarketplaceFetcher {
  return async (url) => {
    for (const map of maps) {
      const body = map.get(url);
      if (body !== undefined) return { status: 200, body, contentType: null };
    }
    throw new Error(`unfetched URL in test fixture: ${url}`);
  };
}

function mergeMaps(...maps: ReadonlyArray<ReadonlyMap<string, Uint8Array>>): Map<string, Uint8Array> {
  return new Map(maps.flatMap((map) => [...map.entries()]));
}

function tamperCss(
  source: ReadonlyMap<string, Uint8Array>,
  suffix: string,
): Map<string, Uint8Array> {
  const result = new Map(source);
  for (const [url, body] of result) {
    if (url.endsWith(".css")) {
      result.set(url, new Uint8Array(Buffer.concat([Buffer.from(body), Buffer.from(suffix)])));
    }
  }
  return result;
}

test("signed catalog verification enforces key pinning, threshold, tamper detection and source trust", async () => {
  const root = await makeRoot("stremiox-market-signatures-");
  const env = envFor(root);
  try {
    const fixture = await writeFixture(root, env, "signed-theme");
    const remote = await remoteEntryFromFixture(
      fixture,
      env,
      "https://fixture.invalid/signed/theme/signed-theme@1.0.0/",
    );
    const catalog = makeCatalog("Signed", [{ ...remote.entry, trust: "verified" }]);
    const alpha = createKey("alpha-2026");
    const beta = createKey("beta-2026");
    const source = makeSource(
      "alpha",
      "https://fixture.invalid/signed/catalog.json",
      [alpha, beta],
      { trust: "community", priority: 4, minSignatures: 2 },
    );

    const verified = verifyRemoteCatalog(signCatalog(catalog, [alpha, beta]), source, {
      fetchedAt: "2026-11-29T12:00:00.000Z",
    });
    assert.equal(verified.catalog.entries.length, 1);
    assert.equal(verified.catalog.entries[0]?.trust, "community", "source policy overrides catalog trust");
    assert.equal(verified.provenance.trust, "community");
    assert.equal(verified.provenance.priority, 4);
    assert.equal(verified.provenance.signatureCount, 2);
    assert.deepEqual(verified.provenance.keyIds, ["alpha-2026", "beta-2026"]);
    assert.ok(verified.signatures.every((signature) => signature.valid));
    assert.match(verified.envelopeDigest, /^[a-f0-9]{64}$/);

    const envelope = signCatalog(catalog, [alpha, beta]) as {
      catalog: LocalCatalog;
      signatures: unknown[];
    };
    envelope.catalog = {
      ...catalog,
      entries: [{ ...catalog.entries[0] as MarketplaceEntry, name: "Tampered name" }],
    };
    assert.throws(() => verifyRemoteCatalog(envelope, source), MarketplaceValidationError);

    const singleSignature = signCatalog(catalog, [alpha]);
    assert.throws(
      () => verifyRemoteCatalog(singleSignature, source),
      /requires 2/,
      "a lower signature count must fail the pinned threshold",
    );

    const rogue = createKey("rogue-2026");
    assert.throws(
      () => verifyRemoteCatalog(signCatalog(catalog, [rogue]), source),
      MarketplaceValidationError,
      "an unpinned key must not satisfy the threshold",
    );
    const singleKeySource = makeSource(
      "alpha",
      "https://fixture.invalid/signed/catalog.json",
      [alpha],
    );
    assert.throws(
      () => verifyRemoteCatalog(signCatalog(catalog, [rogue]), singleKeySource),
      /valid signature/,
    );
  } finally {
    await cleanup(root);
  }
});

test("refresh merges signed sources by priority, preserves cached snapshots on network failure and keeps local fallback", async () => {
  const root = await makeRoot("stremiox-market-merge-");
  const env = envFor(root);
  const alphaRoot = await makeRoot("stremiox-market-alpha-");
  const betaRoot = await makeRoot("stremiox-market-beta-");
  try {
    const local = await writeFixture(root, env, "local-only");
    await writeCatalog(env, [local]);
    await writeContext(env);

    const alphaKey = createKey("alpha-2026");
    const betaKey = createKey("beta-2026");
    assert.equal((await addSource("alpha", "https://fixture.invalid/alpha/catalog.json", {
      env,
      confirmed: true,
      publicKeys: { [alphaKey.keyId]: alphaKey.publicKey },
      priority: 1,
    })).status, "ok");
    assert.equal((await addSource("beta", "https://fixture.invalid/beta/catalog.json", {
      env,
      confirmed: true,
      publicKeys: { [betaKey.keyId]: betaKey.publicKey },
      priority: 10,
    })).status, "ok");

    const alphaFixture = await writeFixture(alphaRoot, envFor(alphaRoot), "shared", {
      source: "packages/theme/shared@1.0.0",
    });
    const betaFixture = await writeFixture(betaRoot, envFor(betaRoot), "shared", {
      source: "packages/theme/shared@1.0.0",
    });
    const alphaRemote = await remoteEntryFromFixture(
      alphaFixture,
      envFor(alphaRoot),
      "https://fixture.invalid/alpha/packages/theme/shared@1.0.0/",
    );
    const betaRemote = await remoteEntryFromFixture(
      betaFixture,
      envFor(betaRoot),
      "https://fixture.invalid/beta/packages/theme/shared@1.0.0/",
    );
    const alphaEntry: MarketplaceEntry = { ...alphaRemote.entry, name: "Alpha shared" };
    const betaEntry: MarketplaceEntry = { ...betaRemote.entry, name: "Beta shared" };
    const alphaUrl = "https://fixture.invalid/alpha/catalog.json";
    const betaUrl = "https://fixture.invalid/beta/catalog.json";
    const responses = new Map<string, Uint8Array>([
      [alphaUrl, jsonResponse(signCatalog(makeCatalog("Alpha", [alphaEntry]), [alphaKey])).body],
      [betaUrl, jsonResponse(signCatalog(makeCatalog("Beta", [betaEntry]), [betaKey])).body],
    ]);

    const beforeRefresh = await browseCatalog({ env });
    assert.deepEqual(beforeRefresh.data?.map((entry) => entry.id), ["local-only"]);

    const refreshed = await refreshSources(env, { fetcher: fetcherFromMaps(responses) });
    assert.equal(refreshed.status, "ok");
    assert.equal(refreshed.data?.fetched, 2);
    assert.equal(refreshed.data?.updated, 2);
    assert.deepEqual(refreshed.data?.outcomes.map((outcome) => outcome.status), ["updated", "updated"]);

    const all = await browseCatalog({ env });
    assert.deepEqual(all.data?.map((entry) => entry.id), ["local-only", "shared"]);
    assert.equal(all.data?.find((entry) => entry.id === "shared")?.name, "Beta shared");

    const alphaOnly = await browseCatalog({ env, source: "alpha" });
    assert.equal(alphaOnly.data?.[0]?.name, "Alpha shared");
    const betaOnly = await browseCatalog({ env, source: "beta" });
    assert.equal(betaOnly.data?.[0]?.name, "Beta shared");
    const localOnly = await browseCatalog({ env, scope: "local" });
    assert.deepEqual(localOnly.data?.map((entry) => entry.id), ["local-only"]);
    const remoteOnly = await browseCatalog({ env, scope: "remote" });
    assert.deepEqual(remoteOnly.data?.map((entry) => entry.id), ["shared"]);

    const overview = await getMarketplaceOverview({ env });
    assert.equal(overview.data?.sources.length, 2);
    assert.ok(overview.data?.sources.every((source) => source.status === "cached"));
    assert.equal(overview.data?.counts.local, 1);
    assert.equal(overview.data?.counts.remote, 1);

    const cachedBefore = await readTextFile(getRemoteSnapshotsPath(env));
    const offline = await refreshSources(env, {
      fetcher: async () => { throw new Error("simulated network outage"); },
    });
    assert.equal(offline.status, "ok");
    assert.equal(offline.data?.offline, true);
    assert.equal(offline.data?.fetched, 0);
    assert.deepEqual(offline.data?.outcomes.map((outcome) => outcome.status), ["failed", "failed"]);
    assert.equal(await readTextFile(getRemoteSnapshotsPath(env)), cachedBefore);
    const afterOutage = await browseCatalog({ env });
    assert.equal(afterOutage.data?.find((entry) => entry.id === "shared")?.name, "Beta shared");
    assert.equal((await browseCatalog({ env, scope: "local" })).data?.length, 1);
    assert.ok((await readAudit(env)).some((line) => line.includes("sources-refresh")));

    assert.equal((await removeSource("beta", { env, confirmed: true })).status, "ok");
    assert.equal((await browseCatalog({ env, source: "beta" })).data?.length, 0);
    assert.equal((await browseCatalog({ env })).data?.find((entry) => entry.id === "shared")?.name, "Alpha shared");
    assert.equal((await removeSource("alpha", { env, confirmed: true })).status, "ok");
    assert.deepEqual((await browseCatalog({ env })).data?.map((entry) => entry.id), ["local-only"]);
    assert.deepEqual((await browseCatalog({ env, scope: "remote" })).data, []);
    const purged = await readJsonFile<{ snapshots: unknown[] }>(getRemoteSnapshotsPath(env));
    assert.equal(purged.snapshots.length, 0, "removing a source must purge its cached snapshot");
  } finally {
    await cleanup(root);
    await cleanup(alphaRoot);
    await cleanup(betaRoot);
  }
});

test("remote updates verify downloaded bytes before installation and retain provenance", async () => {
  const root = await makeRoot("stremiox-market-remote-install-");
  const env = envFor(root);
  const sourceRoot = await makeRoot("stremiox-market-remote-source-");
  const sourceEnv = envFor(sourceRoot);
  try {
    const local = await writeFixture(root, env, "remote-app");
    await writeCatalog(env, [local]);
    await writeContext(env);
    assert.equal((await installFromCatalog("remote-app", {
      env,
      confirmed: true,
      shellFetcher: fixtureShellFetcher(),
    })).status, "ok");

    const key = createKey("publisher-2026");
    assert.equal((await addSource("publisher", "https://fixture.invalid/publisher/catalog.json", {
      env,
      confirmed: true,
      publicKeys: { [key.keyId]: key.publicKey },
      trust: "verified",
      priority: 10,
    })).status, "ok");

    const v2Fixture = await writeFixture(sourceRoot, sourceEnv, "remote-app", { version: "2.0.0" });
    const v2 = await remoteEntryFromFixture(
      v2Fixture,
      sourceEnv,
      "https://fixture.invalid/publisher/packages/theme/remote-app@2.0.0/",
    );
    const catalogUrl = "https://fixture.invalid/publisher/catalog.json";
    const v2Responses = mergeMaps(
      new Map([[catalogUrl, jsonResponse(signCatalog(makeCatalog("Publisher", [v2.entry]), [key])).body]]),
      v2.files,
    );
    const refreshed = await refreshSources(env, { fetcher: fetcherFromMaps(v2Responses) });
    assert.equal(refreshed.status, "ok");
    assert.equal(refreshed.data?.updated, 1);

    const localCheck = await checkForUpdate("remote-app", { env });
    assert.equal(localCheck.status, "ok");
    assert.equal(localCheck.data?.availableVersion, "1.0.0", "default checks stay local-only");
    assert.equal(localCheck.data?.updateAvailable, false);
    const localInstall = await installFromCatalog("remote-app", {
      env,
      confirmed: true,
      version: "2.0.0",
    });
    assert.equal(localInstall.status, "cancelled", "default installs must not select a remote version");

    const check = await checkForUpdate("remote-app", { env, source: "publisher" });
    assert.equal(check.status, "ok");
    assert.equal(check.data?.availableVersion, "2.0.0");
    assert.equal(check.data?.updateAvailable, true);

    const updated = await updateFromCatalog("remote-app", {
      env,
      source: "publisher",
      confirmed: true,
      fetcher: fetcherFromMaps(v2Responses),
      shellFetcher: fixtureShellFetcher(),
    });
    assert.equal(updated.status, "ok", updated.message);
    assert.equal(updated.data?.applied, true);
    const record = (await readRegistry(env)).packages.find((item) => item.id === "remote-app");
    assert.equal(record?.version, "2.0.0");
    assert.equal(record?.origin?.source, "publisher");
    assert.equal(record?.origin?.trust, "verified");
    assert.equal(record?.origin?.signatureCount, 1);
    assert.ok((Object.keys(record?.files ?? {})).includes("manifest.json"));
    assert.match(record?.packagePath ?? "", /remote-app@2\.0\.0$/);

    const v3Fixture = await writeFixture(sourceRoot, sourceEnv, "remote-app", { version: "3.0.0" });
    const v3 = await remoteEntryFromFixture(
      v3Fixture,
      sourceEnv,
      "https://fixture.invalid/publisher/packages/theme/remote-app@3.0.0/",
    );
    const v3Responses = mergeMaps(
      new Map([[catalogUrl, jsonResponse(signCatalog(makeCatalog("Publisher", [v3.entry]), [key])).body]]),
      v3.files,
    );
    const refreshedV3 = await refreshSources(env, { fetcher: fetcherFromMaps(v3Responses) });
    assert.equal(refreshedV3.data?.updated, 1);

    const beforeTamper = await readRegistry(env);
    const tampered = await updateFromCatalog("remote-app", {
      env,
      source: "publisher",
      confirmed: true,
      fetcher: fetcherFromMaps(tamperCss(v3Responses, "/* tampered */\n")),
      shellFetcher: fixtureShellFetcher(),
    });
    assert.equal(tampered.status, "incompatible", tampered.message);
    assert.match(tampered.message, /integrity mismatch/);
    assert.deepEqual(await readRegistry(env), beforeTamper);
    assert.match((await readAudit(env)).at(-1) ?? "", /integrity mismatch/);
  } finally {
    await cleanup(root);
    await cleanup(sourceRoot);
  }
});

test("built-in community source is signed and its published files match the signed hashes", async () => {
  const root = await makeRoot("stremiox-market-community-");
  const env = envFor(root);
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  try {
    assert.equal((await addDefaultSources({ env })).status, "cancelled");
    const added = await addDefaultSources({ env, confirmed: true });
    assert.equal(added.status, "ok");
    assert.equal(added.data?.length, 1);
    assert.equal(added.data?.[0]?.trust, "verified");
    assert.deepEqual(Object.keys(added.data?.[0]?.publicKeys ?? {}), ["community-2026"]);
    assert.equal((await addDefaultSources({ env, confirmed: true })).data?.length, 0);
    assert.deepEqual((await listSources(env)).data?.map((source) => source.name), ["community"]);

    const source = getDefaultSources()[0];
    assert.ok(source !== undefined);
    const document: unknown = JSON.parse(
      await readFile(path.join(repoRoot, "marketplace", "community", "catalog.json"), "utf8"),
    );
    const verification = verifyRemoteCatalog(document, source, {
      fetchedAt: "2026-11-29T00:00:00.000Z",
    });
    assert.ok(verification.signatures.every((signature) => signature.valid));
    assert.ok(verification.catalog.entries.length > 0);

    const rawPrefix = "https://raw.githubusercontent.com/Zxldrok/StremioX/main/";
    const responses = new Map<string, Uint8Array>();
    for (const entry of verification.catalog.entries) {
      for (const [relativePath, url] of Object.entries(entry.files ?? {})) {
        assert.ok(url.startsWith(rawPrefix), `unexpected file URL: ${url}`);
        const localPath = path.resolve(repoRoot, ...url.slice(rawPrefix.length).split("/"));
        assert.ok(
          localPath.toLowerCase().startsWith(repoRoot.toLowerCase() + path.sep.toLowerCase()),
          `published path escapes the repository: ${relativePath}`,
        );
        responses.set(url, new Uint8Array(await readFile(localPath)));
      }
    }
    for (const entry of verification.catalog.entries) {
      await ensurePackageFiles(entry, env, { fetcher: fetcherFromMaps(responses) });
      await validatePackage(entry, {
        version: 1,
        shellVersion: "4.4.181",
        uiBuild: null,
        updatedAt: "2026-11-29T00:00:00.000Z",
      }, env);
    }

    const snapshotsBefore = await readJsonFile<unknown>(getRemoteSnapshotsPath(env)).catch(() => null);
    assert.equal(snapshotsBefore, null, "add-default must not fetch or cache a catalog implicitly");
  } finally {
    await cleanup(root);
  }
});
