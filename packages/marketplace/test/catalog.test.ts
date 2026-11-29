import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import {
  browseCatalog,
  MarketplaceValidationError,
  parseLocalCatalog,
  parseMarketplaceEntry,
  showPackage,
} from "../src/index.js";
import {
  cleanup,
  envFor,
  fixtureShellFetcher,
  makeRoot,
  readAudit,
  writeCatalog,
  writeContext,
  writeFixture,
} from "./helpers.js";

test("catalog parsing accepts complete entries and rejects unsafe declarations", async () => {
  const root = await makeRoot("stremiox-market-catalog-");
  const env = envFor(root);
  try {
    const base = await writeFixture(root, env, "valid-theme");
    const extension = await writeFixture(root, env, "valid-ext", {
      kind: "extension",
      screenshot: false,
    });
    const catalog = { version: 1, name: "Test", updatedAt: "", entries: [base, extension] };
    const parsed = parseLocalCatalog(catalog);
    assert.equal(parsed.entries.length, 2);
    assert.equal(parsed.entries[0]?.publisher, "Local Test");
    assert.equal(parsed.entries[0]?.license, "MIT");
    assert.equal(parsed.entries[0]?.screenshots[0], "screenshots/preview.png");
    assert.ok(Object.keys(parsed.entries[0]?.integrity ?? {}).length >= 2);

    assert.throws(
      () => parseLocalCatalog({
        ...catalog,
        entries: [base, { ...extension, id: "valid-theme" }],
      }),
      /duplicate id 'valid-theme' across kinds/,
    );
    assert.throws(
      () => parseMarketplaceEntry({ ...base, id: "../escape" }, 0),
      MarketplaceValidationError,
    );
    assert.throws(
      () => parseMarketplaceEntry({ ...base, source: "../../outside" }, 0),
      MarketplaceValidationError,
    );
    assert.throws(
      () => parseMarketplaceEntry({ ...base, integrity: { "theme.css": "sha512:abc" } }, 0),
      /unsupported or malformed integrity algorithm/,
    );
    assert.throws(
      () => parseMarketplaceEntry({ ...base, screenshots: ["../secret.png"] }, 0),
      MarketplaceValidationError,
    );
    assert.throws(
      () => parseMarketplaceEntry({ ...base, trust: "root" }, 0),
      MarketplaceValidationError,
    );
  } finally {
    await cleanup(root);
  }
});

test("browse filters by kind and show resolves local screenshots", async () => {
  const root = await makeRoot("stremiox-market-browse-");
  const env = envFor(root);
  try {
    assert.deepEqual((await browseCatalog({ env })).data, [], "missing catalog is treated as empty");
    const theme = await writeFixture(root, env, "browse-theme");
    const extension = await writeFixture(root, env, "browse-ext", { kind: "extension" });
    await writeCatalog(env, [theme, extension]);
    await writeContext(env);

    const all = await browseCatalog({ env });
    assert.equal(all.status, "ok");
    assert.equal(all.data?.length, 2);

    const themes = await browseCatalog({ env, kind: "theme" });
    assert.deepEqual(themes.data?.map((entry) => entry.id), ["browse-theme"]);

    const shown = await showPackage("browse-theme", { env, shellFetcher: fixtureShellFetcher() });
    assert.equal(shown.status, "ok");
    assert.equal(shown.data?.entry.name, "Package browse-theme");
    assert.equal(shown.data?.screenshots.length, 1);
    assert.match(shown.data?.screenshots[0] ?? "", /screenshots[\\/]preview\.png$/);
    assert.equal(shown.data?.compatibilityIssues.length, 0);

    const missing = await showPackage("does-not-exist", { env });
    assert.equal(missing.status, "cancelled");
  } finally {
    await cleanup(root);
  }
});

test("sources require https, a pinned Ed25519 key and confirmation before recording", async () => {
  const root = await makeRoot("stremiox-market-sources-");
  const env = envFor(root);
  try {
    const { addSource, listSources, removeSource } = await import("../src/index.js");
    const pair = generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const unconfirmed = await addSource("primary", "https://example.invalid/catalog.json", {
      env,
      keyId: "primary-2026",
      publicKey: pair.publicKey,
    });
    assert.equal(unconfirmed.status, "cancelled");

    const missingKey = await addSource("primary", "https://example.invalid/catalog.json", {
      env,
      confirmed: true,
    });
    assert.equal(missingKey.status, "incompatible");
    assert.match(missingKey.message, /pinned Ed25519 public key/);

    const rejectedHttp = await addSource("insecure", "http://127.0.0.1:8080/catalog.json", {
      env,
      confirmed: true,
      keyId: "primary-2026",
      publicKey: pair.publicKey,
    });
    assert.equal(rejectedHttp.status, "incompatible");
    const rejectedCredentials = await addSource("bad", "https://user:pass@example.invalid/x", {
      env,
      confirmed: true,
      keyId: "primary-2026",
      publicKey: pair.publicKey,
    });
    assert.equal(rejectedCredentials.status, "incompatible");

    const added = await addSource("primary", "https://example.invalid/catalog.json", {
      env,
      confirmed: true,
      keyId: "primary-2026",
      publicKey: pair.publicKey,
      trust: "verified",
      priority: 7,
    });
    assert.equal(added.status, "ok");
    assert.equal(added.data?.url, "https://example.invalid/catalog.json");
    assert.equal(added.data?.trust, "verified");
    assert.equal(added.data?.priority, 7);
    assert.deepEqual(Object.keys(added.data?.publicKeys ?? {}), ["primary-2026"]);

    const listed = await listSources(env);
    assert.deepEqual(listed.data?.map((source) => source.name), ["primary"]);

    const removed = await removeSource("primary", { env, confirmed: true });
    assert.equal(removed.status, "ok");
    assert.equal((await listSources(env)).data?.length, 0);
  } finally {
    await cleanup(root);
  }
});

test("audit entries are append-only JSONL with source, digest and decision", async () => {
  const root = await makeRoot("stremiox-market-audit-");
  const env = envFor(root);
  try {
    const theme = await writeFixture(root, env, "audit-theme");
    await writeCatalog(env, [theme]);
    await writeContext(env);

    const { installFromCatalog } = await import("../src/index.js");
    const denied = await installFromCatalog("audit-theme", { env });
    assert.equal(denied.status, "cancelled");

    const installed = await installFromCatalog("audit-theme", {
      env,
      confirmed: true,
      shellFetcher: fixtureShellFetcher(),
    });
    assert.equal(installed.status, "ok");

    const lines = await readAudit(env);
    assert.equal(lines.length, 2);
    const [deniedEntry, acceptedEntry] = lines.map((line) => JSON.parse(line));
    assert.equal(deniedEntry.decision, "rejected");
    assert.match(deniedEntry.reason, /--confirm/);
    assert.equal(acceptedEntry.decision, "accepted");
    assert.equal(acceptedEntry.source, "local");
    assert.match(acceptedEntry.digest, /^[a-f0-9]{64}$/);
    assert.equal(acceptedEntry.id, "audit-theme");
    assert.equal(acceptedEntry.toVersion, "1.0.0");
  } finally {
    await cleanup(root);
  }
});
