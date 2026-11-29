import assert from "node:assert/strict";
import { mkdir, rename, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  assertSafeSourceUrl,
  installFromCatalog,
  isSafeRelativePath,
  MarketplaceValidationError,
  normalizeIntegrityHash,
  resolveEntryRoot,
  validatePackage,
} from "../src/index.js";
import {
  cleanup,
  envFor,
  fixtureShellFetcher,
  makeRoot,
  readRegistry,
  writeCatalog,
  writeContext,
  writeFixture,
} from "./helpers.js";

test("relative-path and source-URL guards reject traversal, absolute paths and insecure URLs", () => {
  assert.equal(isSafeRelativePath("packages/theme/a@1.0.0"), true);
  for (const value of ["../outside", "/etc/passwd", "C:\\secret", "a\\b", "packages/../../x"]) {
    assert.equal(isSafeRelativePath(value), false, value);
  }
  assert.equal(assertSafeSourceUrl("https://example.invalid/catalog.json"), "https://example.invalid/catalog.json");
  for (const value of [
    "http://127.0.0.1:8080/catalog.json",
    "ftp://example.invalid/x",
    "file:///C:/secret",
    "data:text/plain,hello",
    "https://user:pass@example.invalid/x",
  ]) {
    assert.throws(() => assertSafeSourceUrl(value), MarketplaceValidationError, value);
  }
});

test("integrity hashes accept uppercase hex and normalize it to lowercase", () => {
  const digest = "a".repeat(63) + "F";
  assert.equal(normalizeIntegrityHash(digest, "hash"), digest.toLowerCase());
  assert.equal(normalizeIntegrityHash(`sha256:${digest}`, "hash"), digest.toLowerCase());
  assert.throws(
    () => normalizeIntegrityHash(`sha512:${digest}`, "hash"),
    /unsupported or malformed integrity algorithm/,
  );
});

test("absolute and traversal package sources are rejected before install", async () => {
  const root = await makeRoot("stremiox-market-escape-");
  const env = envFor(root);
  try {
    const outside = path.join(root, "outside-package");
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(outside, "manifest.json"), "{}");

    const absolute = await writeFixture(root, env, "absolute-entry", {
      source: null,
      localDirectory: outside,
    });
    const traversal = await writeFixture(root, env, "traversal-entry", {
      source: "../../outside-package",
    });
    await writeCatalog(env, [absolute]);
    await writeContext(env);

    await assert.rejects(
      () => resolveEntryRoot(absolute, env),
      /outside the marketplace root/,
    );
    await assert.rejects(
      () => resolveEntryRoot(traversal, env),
      /safe relative POSIX path/,
    );
    const result = await installFromCatalog("absolute-entry", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(result.status, "incompatible", result.message);
    assert.match(result.message, /outside the marketplace root/);
    assert.equal((await readRegistry(env)).packages.length, 0);
  } finally {
    await cleanup(root);
  }
});

test("junction/symlink package directories are rejected", async (t) => {
  const root = await makeRoot("stremiox-market-symlink-");
  const env = envFor(root);
  try {
    const entry = await writeFixture(root, env, "linked-theme");
    const expected = path.join(root, "appdata", "StremioX", "marketplace", "packages", "theme", "linked-theme@1.0.0");
    const real = `${expected}-real`;
    await rename(expected, real);
    try {
      await symlink(real, expected, "junction");
    } catch (error) {
      t.skip(`junction creation is unavailable on this host: ${String(error)}`);
      return;
    }

    await writeCatalog(env, [entry]);
    await writeContext(env);
    const result = await installFromCatalog("linked-theme", { env, confirmed: true, shellFetcher: fixtureShellFetcher() });
    assert.equal(result.status, "incompatible", result.message);
    assert.match(result.message, /symlink|junction/i);
    assert.equal((await readRegistry(env)).packages.length, 0);
  } finally {
    await cleanup(root);
  }
});

test("symlinked files inside a package are rejected by integrity validation", async (t) => {
  const root = await makeRoot("stremiox-market-filelink-");
  const env = envFor(root);
  try {
    const entry = await writeFixture(root, env, "linked-file");
    const rootDir = path.join(root, "appdata", "StremioX", "marketplace", "packages", "theme", "linked-file@1.0.0");
    const css = path.join(rootDir, "theme.css");
    const replacement = path.join(rootDir, "theme-real.css");
    await rename(css, replacement);
    try {
      await symlink(replacement, css, "file");
    } catch (error) {
      t.skip(`file symlink creation is unavailable on this host: ${String(error)}`);
      return;
    }

    const context = {
      version: 1 as const,
      shellVersion: "4.4.181",
      uiBuild: "test-build",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    await assert.rejects(
      () => validatePackage(entry, context, env),
      /symlinks are not allowed/,
    );
  } finally {
    await cleanup(root);
  }
});
