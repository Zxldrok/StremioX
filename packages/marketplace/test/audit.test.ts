import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";
import test from "node:test";
import {
  auditSources,
  getCatalogPath,
  getRemoteSnapshotsPath,
  writeSnapshots,
  writeSources,
} from "../src/index.js";
import { cleanup, envFor, makeRoot, writeCatalog } from "./helpers.js";

function publicKey(): string {
  return generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  }).publicKey;
}

const TEST_KEY = publicKey();

test("audits an empty isolated marketplace without fetching or writing", async () => {
  const root = await makeRoot("stremiox-audit-empty-");
  const env = envFor(root);
  try {
    const result = await auditSources(env);
    assert.equal(result.status, "ok");
    assert.equal(result.data?.status, "ok");
    assert.equal(result.data?.localCatalogAvailable, true);
    assert.deepEqual(result.data?.sources, []);
    assert.deepEqual(result.data?.summary, {
      total: 0, healthy: 0, attention: 0, disabled: 0, cached: 0,
    });
  } finally {
    await cleanup(root);
  }
});

test("summarizes signed source provenance and cache state without key material", async () => {
  const root = await makeRoot("stremiox-audit-sources-");
  const env = envFor(root);
  try {
    await writeCatalog(env, []);
    await writeSources({
      version: 1,
      sources: [
        {
          name: "community",
          url: "https://example.invalid/catalog.json",
          label: "Community",
          homepage: "https://example.invalid",
          enabled: true,
          addedAt: "2026-01-01T00:00:00.000Z",
          trust: "community",
          publicKeys: { "test-key": TEST_KEY },
          minSignatures: 1,
          priority: 10,
        },
        {
          name: "verified",
          url: "https://example.invalid/verified.json",
          enabled: true,
          addedAt: "2026-01-01T00:00:00.000Z",
          trust: "verified",
          publicKeys: { "key-a": TEST_KEY, "key-b": publicKey() },
          minSignatures: 2,
          priority: 0,
        },
        {
          name: "legacy",
          url: "https://example.invalid/legacy.json",
          enabled: false,
          addedAt: "2026-01-01T00:00:00.000Z",
          trust: "community",
          publicKeys: { "test-key": TEST_KEY },
          minSignatures: 1,
          priority: 0,
        },
      ],
    }, env);
    const result = await auditSources(env);
    assert.equal(result.status, "ok");
    assert.equal(result.data?.status, "ok");
    assert.equal(result.data?.summary.healthy, 2);
    assert.equal(result.data?.summary.attention, 0);
    assert.equal(result.data?.summary.disabled, 1);
    const community = result.data?.sources.find((source) => source.name === "community");
    assert.deepEqual(community?.keyIds, ["test-key"]);
    assert.equal(community?.status, "healthy");
    const verified = result.data?.sources.find((source) => source.name === "verified");
    assert.equal(verified?.status, "healthy");
    assert.equal(verified?.minSignatures, 2);
    const legacy = result.data?.sources.find((source) => source.name === "legacy");
    assert.equal(legacy?.status, "disabled");
    assert.ok((legacy?.findings.length ?? 0) >= 1);
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes(TEST_KEY), "audit leaked public key material");
  } finally {
    await cleanup(root);
  }
});

test("flags an unreadable local catalog without mutating it", async () => {
  const root = await makeRoot("stremiox-audit-broken-");
  const env = envFor(root);
  try {
    await writeCatalog(env, []);
    const catalogPath = getCatalogPath(env);
    await writeFile(catalogPath, "{invalid-json", "utf8");
    const result = await auditSources(env);
    assert.equal(result.status, "ok");
    assert.equal(result.data?.status, "attention");
    assert.equal(result.data?.localCatalogAvailable, false);
    assert.equal(await readFile(catalogPath, "utf8"), "{invalid-json");
  } finally {
    await cleanup(root);
  }
});

test("leaves cached snapshots untouched", async () => {
  const root = await makeRoot("stremiox-audit-cache-");
  const env = envFor(root);
  try {
    await writeCatalog(env, []);
    await writeSnapshots({
      version: 1,
      snapshots: [{
        version: 1,
        source: "stale-source",
        url: "https://example.invalid/catalog.json",
        envelopeDigest: "a".repeat(64),
        fetchedAt: "2026-01-01T00:00:00.000Z",
        provenance: {
          source: "stale-source",
          url: "https://example.invalid/catalog.json",
          trust: "community",
          keyIds: ["test-key"],
          signatureCount: 1,
          priority: 0,
          catalogDigest: "b".repeat(64),
          catalogUpdatedAt: "2026-01-01T00:00:00.000Z",
          fetchedAt: "2026-01-01T00:00:00.000Z",
        },
        catalog: {
          version: 1,
          name: "Remote",
          updatedAt: "2026-01-01T00:00:00.000Z",
          entries: [],
        },
      }],
    }, env);
    const result = await auditSources(env);
    assert.equal(result.status, "ok");
    assert.equal(result.data?.summary.cached, 0, "uncached sources must not be counted as cached");
    const snapshotStillPresent = await access(getRemoteSnapshotsPath(env))
      .then(() => true)
      .catch(() => false);
    assert.equal(snapshotStillPresent, true, "audit must not overwrite cached snapshots");
  } finally {
    await cleanup(root);
  }
});
