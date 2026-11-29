import assert from "node:assert/strict";
import { readJsonFile } from "@stremiox/core";
import { readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { getExtensionDirectory } from "@stremiox/extensions";
import {
  getThemeDirectory,
  getThemeTrashDirectory,
  type ThemeManifest,
} from "@stremiox/themes";
import {
  installFromCatalog,
  removeFromCatalog,
  updateFromCatalog,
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

test("install verifies integrity, orders dependencies and delegates to package APIs", async () => {
  const root = await makeRoot("stremiox-market-install-");
  const env = envFor(root);
  try {
    const dependency = await writeFixture(root, env, "dep-base");
    const main = await writeFixture(root, env, "main-theme", { requires: ["dep-base"] });
    const extension = await writeFixture(root, env, "sample-ext", { kind: "extension" });
    await writeCatalog(env, [main, dependency, extension]);
    await writeContext(env);

    const result = await installFromCatalog("main-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(result.status, "ok", result.message);
    assert.deepEqual(result.data?.order.map((item) => item.id), ["dep-base", "main-theme"]);
    assert.equal((await readRegistry(env)).packages.length, 2);
    assert.ok((await readdir(getThemeDirectory("dep-base", env))).includes("manifest.json"));
    assert.ok((await readdir(getThemeDirectory("main-theme", env))).includes("theme.css"));

    const extensionResult = await installFromCatalog("sample-ext", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(extensionResult.status, "ok", extensionResult.message);
    assert.ok((await readdir(getExtensionDirectory("sample-ext", env))).includes("manifest.json"));
    assert.equal((await readRegistry(env)).packages.length, 3);

    const lines = await readAudit(env);
    const decisions = lines.map((line) => JSON.parse(line).decision);
    assert.deepEqual(decisions, ["accepted", "accepted"]);
  } finally {
    await cleanup(root);
  }
});

test("install rejects tampered integrity before any state mutation", async () => {
  const root = await makeRoot("stremiox-market-tamper-");
  const env = envFor(root);
  try {
    const entry = await writeFixture(root, env, "tampered-theme", { tamper: true });
    await writeCatalog(env, [entry]);
    await writeContext(env);

    const result = await installFromCatalog("tampered-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(result.status, "incompatible", result.message);
    assert.match(result.message, /integrity mismatch/);
    assert.equal((await readRegistry(env)).packages.length, 0);
    assert.equal((await readdir(getThemeDirectory("tampered-theme", env)).catch(() => [])).length, 0);

    const lines = await readAudit(env);
    assert.equal(JSON.parse(lines[0] ?? "{}").decision, "rejected");
  } finally {
    await cleanup(root);
  }
});

test("install rejects packages outside the detector compatibility context", async () => {
  const root = await makeRoot("stremiox-market-compat-");
  const env = envFor(root);
  try {
    const entry = await writeFixture(root, env, "incompat-theme", {
      shellRange: ">=4.4.0 <=4.5.0",
    });
    await writeCatalog(env, [entry]);
    await writeContext(env, "4.3.0", "test-build");

    const result = await installFromCatalog("incompat-theme", {
      env,
      confirmed: true,
      shellFetcher: fixtureShellFetcher("4.3.0"),
    });
    assert.equal(result.status, "incompatible", result.message);
    assert.match(result.message, /requires Stremio/);
    assert.equal((await readRegistry(env)).packages.length, 0);
    assert.match(JSON.parse((await readAudit(env))[0] ?? "{}").reason, /incompatible/);
  } finally {
    await cleanup(root);
  }
});

test("missing confirmation is a cancelled, audited no-op for installs", async () => {
  const root = await makeRoot("stremiox-market-confirm-");
  const env = envFor(root);
  try {
    const entry = await writeFixture(root, env, "confirm-theme");
    await writeCatalog(env, [entry]);
    await writeContext(env);

    const result = await installFromCatalog("confirm-theme", { env });
    assert.equal(result.status, "cancelled");
    assert.match(result.message, /--confirm/);
    assert.equal((await readRegistry(env)).packages.length, 0);
    assert.equal(JSON.parse((await readAudit(env))[0] ?? "{}").decision, "rejected");
  } finally {
    await cleanup(root);
  }
});

test("remove delegates to the uninstall API and preserves .trash recovery", async () => {
  const root = await makeRoot("stremiox-market-remove-");
  const env = envFor(root);
  try {
    const entry = await writeFixture(root, env, "removable-theme");
    await writeCatalog(env, [entry]);
    await writeContext(env);
    assert.equal((await installFromCatalog("removable-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() })).status, "ok");

    const denied = await removeFromCatalog("removable-theme", { env });
    assert.equal(denied.status, "cancelled");
    assert.equal((await readRegistry(env)).packages.length, 1);

    const removed = await removeFromCatalog("removable-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(removed.status, "ok", removed.message);
    assert.match(removed.data?.recoveredAt ?? "", /\.trash/);
    assert.equal((await readRegistry(env)).packages.length, 0);
    assert.equal((await readdir(getThemeTrashDirectory(env))).length, 1);
    assert.equal((await readdir(getThemeDirectory("removable-theme", env)).catch(() => [])).length, 0);
    assert.equal(JSON.parse((await readAudit(env)).at(-1) ?? "{}").action, "remove");
  } finally {
    await cleanup(root);
  }
});

test("update --check is read-only and a confirmed update swaps to the new version", async () => {
  const root = await makeRoot("stremiox-market-update-");
  const env = envFor(root);
  try {
    const v1 = await writeFixture(root, env, "updatable", { version: "1.0.0" });
    await writeCatalog(env, [v1]);
    await writeContext(env);
    assert.equal((await installFromCatalog("updatable", { env, confirmed: true, shellFetcher: fixtureShellFetcher() })).status, "ok");

    const beforeRegistry = JSON.stringify(await readRegistry(env));
    const beforeAudit = (await readAudit(env)).length;
    const v11 = await writeFixture(root, env, "updatable", { version: "1.1.0" });
    await writeCatalog(env, [v1, v11]);
    const check = await updateFromCatalog("updatable", {
      env,
      checkOnly: true,
      shellFetcher: fixtureShellFetcher(),
    });
    assert.equal(check.status, "ok", check.message);
    assert.equal(check.data?.updateAvailable, true);
    assert.equal(check.data?.applied, false);
    assert.equal(JSON.stringify(await readRegistry(env)), beforeRegistry);
    assert.equal((await readAudit(env)).length, beforeAudit);

    const updated = await updateFromCatalog("updatable", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(updated.status, "ok", updated.message);
    assert.equal(updated.data?.applied, true);
    assert.equal((await readRegistry(env)).packages[0]?.version, "1.1.0");
    const installedManifest = await readJsonFile<ThemeManifest>(
      path.join(getThemeDirectory("updatable", env), "manifest.json"),
    );
    assert.equal(installedManifest.version, "1.1.0");
    assert.ok((await readdir(getThemeTrashDirectory(env))).length >= 1);

    const last = JSON.parse((await readAudit(env)).at(-1) ?? "{}");
    assert.equal(last.action, "update");
    assert.equal(last.decision, "accepted");
    assert.equal(last.fromVersion, "1.0.0");
    assert.equal(last.toVersion, "1.1.0");

    const secondCheck = await updateFromCatalog("updatable", {
      env,
      checkOnly: true,
      shellFetcher: fixtureShellFetcher(),
    });
    assert.equal(secondCheck.data?.updateAvailable, false);
  } finally {
    await cleanup(root);
  }
});

test("update rolls back to the previous version when the new install fails", async () => {
  const root = await makeRoot("stremiox-market-rollback-");
  const env = envFor(root);
  try {
    const v1 = await writeFixture(root, env, "rollback-theme", { version: "1.0.0" });
    await writeCatalog(env, [v1]);
    await writeContext(env);
    assert.equal((await installFromCatalog("rollback-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() })).status, "ok");

    // Integrity and compatibility are valid, but installTheme rejects oversized CSS.
    const v2 = await writeFixture(root, env, "rollback-theme", {
      version: "2.0.0",
      largeCss: true,
    });
    await writeCatalog(env, [v1, v2]);
    const failed = await updateFromCatalog("rollback-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(failed.status, "error", failed.message);
    assert.match(failed.message, /rolled back to 1\.0\.0/);

    const registry = await readRegistry(env);
    assert.equal(registry.packages.length, 1);
    assert.equal(registry.packages[0]?.version, "1.0.0");
    const manifest = await readJsonFile<ThemeManifest>(
      path.join(getThemeDirectory("rollback-theme", env), "manifest.json"),
    );
    assert.equal(manifest.version, "1.0.0");
    const last = JSON.parse((await readAudit(env)).at(-1) ?? "{}");
    assert.equal(last.decision, "rolled-back");
  } finally {
    await cleanup(root);
  }
});
