import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashText, readState } from "@stremiox/core";
import {
  ExtensionManifestError,
  parseExtensionManifest,
} from "../src/manifest.js";
import { resolveExtensionOrder } from "../src/manage.js";
import {
  composeEnabledExtensions,
  disableExtension,
  enableExtension,
  installExtension,
  listExtensions,
  uninstallExtension,
  writeExtensionContext,
} from "../src/index.js";

async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
}

function minimalManifest(id: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: `Extension ${id}`,
    version: "1.0.0",
    stremioShellRange: ">=4.4.0 <=4.4.181",
    permissions: ["badge"],
    entrypoint: "main.js",
    files: {},
  };
}

async function writeExtensionPackage(
  root: string,
  id: string,
  source: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const directory = path.join(root, "source", id);
  await mkdir(directory, { recursive: true });
  const manifest = {
    ...minimalManifest(id),
    integrity: { "main.js": await hashText(source) },
    ...overrides,
  };
  await writeFile(
    path.join(directory, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  await writeFile(path.join(directory, "main.js"), source);
  return directory;
}

test("parses valid manifests and rejects unsafe permissions or sources", () => {
  const parsed = parseExtensionManifest(minimalManifest("safe-ext"));
  assert.equal(parsed.id, "safe-ext");
  assert.deepEqual(parsed.permissions, ["badge"]);
  assert.equal(parsed.entrypoint, "main.js");

  assert.throws(
    () => parseExtensionManifest({ ...minimalManifest("bad"), permissions: ["network"] }),
    ExtensionManifestError,
  );
  assert.throws(
    () => parseExtensionManifest({ ...minimalManifest("bad"), files: { css: ["theme.css"] } }),
    ExtensionManifestError,
  );
  assert.throws(
    () => parseExtensionManifest({ ...minimalManifest("bad"), entrypoint: "../main.js" }),
    ExtensionManifestError,
  );
  assert.throws(
    () => parseExtensionManifest({ ...minimalManifest("bad"), stremioShellRange: undefined }),
    ExtensionManifestError,
  );
});

test("rejects dangerous JavaScript at install time", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-extensions-safety-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeExtensionContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const source = await writeExtensionPackage(root, "unsafe-ext", "fetch('https://example.com');");
    const result = await installExtension({ source, env });
    assert.equal(result.status, "incompatible");
    assert.match(result.message, /forbidden source construct/);
  } finally {
    await cleanup(root);
  }
});

test("orders extension dependencies before dependents", () => {
  const manifests = new Map([
    ["base", parseExtensionManifest({ ...minimalManifest("base"), requires: ["dep"] })],
    ["dep", parseExtensionManifest(minimalManifest("dep"))],
  ]);
  const resolved = resolveExtensionOrder(["base"], manifests);
  assert.deepEqual(resolved.order, ["dep", "base"]);
  assert.deepEqual(resolved.issues, []);
});

test("installs, enables, composes, disables and uninstalls extensions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-extensions-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };

  try {
    const context = await writeExtensionContext(
      { shellVersion: "4.4.181", uiBuild: "d81e11" },
      env,
    );
    assert.equal(context.status, "ok");

    const depSource = await writeExtensionPackage(
      root,
      "dep-ext",
      "StremioX.on('ui-ready', function () { StremioX.setBadgeText('DEP'); });\n",
    );
    const baseSource = await writeExtensionPackage(
      root,
      "base-ext",
      "StremioX.on('ui-ready', function () { StremioX.setBadgeText('BASE'); });\n",
      { requires: ["dep-ext"], permissions: ["badge", "notice"] },
    );

    assert.equal((await installExtension({ source: depSource, env })).status, "ok");
    assert.equal((await installExtension({ source: baseSource, env })).status, "ok");

    const summaries = await listExtensions(env);
    assert.equal(summaries.length, 2);
    assert.ok(summaries.every((item) => item.valid && item.compatible));
    assert.deepEqual(summaries.find((item) => item.id === "dep-ext")?.permissions, ["badge"]);

    const enabled = await enableExtension("base-ext", { env });
    assert.equal(enabled.status, "ok");
    assert.deepEqual(enabled.data?.enabledIds, ["dep-ext", "base-ext"]);
    assert.deepEqual((await readState(env)).enabledExtensions, ["dep-ext", "base-ext"]);

    const composed = await composeEnabledExtensions(env);
    assert.deepEqual(composed.issues, []);
    assert.deepEqual(composed.extensionIds, ["dep-ext", "base-ext"]);
    assert.match(composed.js, /sandbox/);
    assert.match(composed.js, /setBadgeText/);
    assert.match(composed.js, /Content-Security-Policy/);
    assert.doesNotThrow(() => new Function(composed.js));

    const disabled = await disableExtension("base-ext", { env });
    assert.equal(disabled.status, "ok");
    assert.deepEqual((await readState(env)).enabledExtensions, ["dep-ext"]);

    await enableExtension("base-ext", { env });
    const removed = await uninstallExtension("base-ext", { env });
    assert.equal(removed.status, "ok");
    assert.deepEqual((await readState(env)).enabledExtensions, ["dep-ext"]);
    assert.equal((await listExtensions(env)).length, 1);

    const removedDep = await uninstallExtension("dep-ext", { env });
    assert.equal(removedDep.status, "ok");
    assert.deepEqual((await readState(env)).enabledExtensions, []);
    const trash = await readdir(path.join(root, "appdata", "StremioX", "extensions", ".trash"));
    assert.equal(trash.length, 2);
  } finally {
    await cleanup(root);
  }
});
