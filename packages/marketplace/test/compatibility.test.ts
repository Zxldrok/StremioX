import assert from "node:assert/strict";
import { parseVersion, parseVersionRange, satisfiesRange } from "@stremiox/core";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  describeCatalogEntry,
  resolveRuntimeCompatibility,
  type ShellFetcher,
} from "../src/index.js";
import { cleanup, envFor, fixtureShellFetcher, makeRoot, writeCatalog, writeContext, writeFixture } from "./helpers.js";

const REAL_SHELL_VERSION = "4.4.183";
const REAL_SHELL_BUILD = "d81e11";

function unknownShellFetcher(): ShellFetcher {
  return async () => ({ status: 200, body: "<html><body>no bundle reference</body></html>" });
}

test("compatibility context comes from the served shell, not stored Desktop metadata", async () => {
  const root = await makeRoot("stremiox-market-runtime-");
  const env = envFor(root);
  try {
    await writeContext(env);
    const resolved = await resolveRuntimeCompatibility({
      env,
      shellFetcher: fixtureShellFetcher(REAL_SHELL_VERSION, REAL_SHELL_BUILD),
    });
    assert.equal(resolved.runtime.status, "detected");
    assert.equal(resolved.context.shellVersion, REAL_SHELL_VERSION);
    assert.equal(resolved.context.uiBuild, REAL_SHELL_BUILD);
  } finally {
    await cleanup(root);
  }
});

test("a failed detection keeps the version unknown instead of reusing installed.json", async () => {
  const root = await makeRoot("stremiox-market-unknown-");
  const env = envFor(root);
  try {
    await writeContext(env);
    const resolved = await resolveRuntimeCompatibility({
      env,
      shellFetcher: unknownShellFetcher(),
    });
    assert.equal(resolved.runtime.status, "unknown");
    assert.equal(resolved.context.shellVersion, null);
    assert.equal(resolved.context.uiBuild, null);
  } finally {
    await cleanup(root);
  }
});

test("an explicit compatibility override is authoritative and performs no shell fetch", async () => {
  const root = await makeRoot("stremiox-market-override-");
  const env = envFor(root);
  try {
    const resolved = await resolveRuntimeCompatibility({
      env,
      compatibility: { shellVersion: "4.4.181", uiBuild: "test-build" },
      shellFetcher: async () => {
        throw new Error("shell fetch must be skipped for an explicit override");
      },
    });
    assert.equal(resolved.runtime.status, "override");
    assert.equal(resolved.context.shellVersion, "4.4.181");
    assert.equal(resolved.context.uiBuild, "test-build");
  } finally {
    await cleanup(root);
  }
});

test("marketplace details distinguish compatible, incompatible and unknown packages", async () => {
  const root = await makeRoot("stremiox-market-compat-status-");
  const env = envFor(root);
  try {
    const compatible = await writeFixture(root, env, "compat-ok", { uiBuild: null });
    const incompatible = await writeFixture(root, env, "compat-bad", {
      shellRange: ">=5.0.0 <=5.1.0",
      uiBuild: null,
    });
    const undecidable = await writeFixture(root, env, "compat-unknown", { uiBuild: null });
    await writeCatalog(env, [compatible, incompatible, undecidable]);

    const detected = fixtureShellFetcher(REAL_SHELL_VERSION, REAL_SHELL_BUILD);
    const okDetails = await describeCatalogEntry("compat-ok", { env, shellFetcher: detected });
    assert.equal(okDetails.status, "ok", okDetails.message);
    assert.equal(okDetails.data?.compatibilityStatus, "compatible");
    assert.deepEqual(okDetails.data?.compatibilityIssues, []);
    assert.equal(okDetails.data?.shellVersion, REAL_SHELL_VERSION);

    const badDetails = await describeCatalogEntry("compat-bad", { env, shellFetcher: detected });
    assert.equal(badDetails.status, "ok", badDetails.message);
    assert.equal(badDetails.data?.compatibilityStatus, "incompatible");
    assert.match(badDetails.data?.compatibilityIssues.join(" ") ?? "", /requires Stremio/);

    const unknownDetails = await describeCatalogEntry("compat-unknown", {
      env,
      shellFetcher: unknownShellFetcher(),
    });
    assert.equal(unknownDetails.status, "ok", unknownDetails.message);
    assert.equal(unknownDetails.data?.compatibilityStatus, "unknown");
    assert.match(unknownDetails.data?.compatibilityIssues.join(" ") ?? "", /shell version is unknown/);
    assert.equal(unknownDetails.data?.shellVersion, null);
  } finally {
    await cleanup(root);
  }
});

test("all 13 signed community packages accept the detected shell version", async () => {
  const catalogPath = fileURLToPath(
    new URL("../../../marketplace/community/catalog.json", import.meta.url),
  );
  const parsed: unknown = JSON.parse(await readFile(catalogPath, "utf8"));
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid signed catalog fixture");
  const entries = (parsed as { catalog?: { entries?: unknown } }).catalog?.entries;
  assert.ok(Array.isArray(entries));
  assert.equal(entries.length, 13);

  const shellVersion = parseVersion(REAL_SHELL_VERSION);
  assert.ok(shellVersion);
  for (const entry of entries as Array<{
    id?: unknown;
    compatibility?: { stremioShellRange?: unknown; stremioUiBuild?: unknown };
  }>) {
    const rangeText = entry.compatibility?.stremioShellRange;
    assert.equal(typeof rangeText, "string", String(entry.id));
    const range = parseVersionRange(String(rangeText));
    assert.ok(range, `invalid range for ${String(entry.id)}`);
    assert.equal(
      satisfiesRange(shellVersion, range),
      true,
      `${String(entry.id)} must accept ${REAL_SHELL_VERSION}`,
    );
    assert.equal(entry.compatibility?.stremioUiBuild, null, String(entry.id));
  }
});
