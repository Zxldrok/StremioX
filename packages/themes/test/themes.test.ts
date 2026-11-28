import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashText, readState } from "@stremiox/core";
import { parseThemeManifest, ThemeManifestError } from "../src/manifest.js";
import { resolveThemeOrder } from "../src/manage.js";
import {
  composeEnabledThemeCss,
  disableTheme,
  enableTheme,
  installTheme,
  listThemes,
  uninstallTheme,
  writeThemeContext,
  type ThemeManifest,
} from "../src/index.js";

async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
}

function minimalManifest(id: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: `Theme ${id}`,
    version: "1.0.0",
    stremioShellRange: ">=4.4.0 <=4.4.181",
    files: { css: ["theme.css"] },
  };
}

async function writeThemePackage(
  root: string,
  id: string,
  css: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const source = path.join(root, "source", id);
  await mkdir(source, { recursive: true });
  const manifest = {
    ...minimalManifest(id),
    integrity: { "theme.css": await hashText(css) },
    ...overrides,
  };
  await writeFile(path.join(source, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(path.join(source, "theme.css"), css);
  return source;
}

test("parses valid manifests and rejects unsafe declarations", () => {
  const parsed = parseThemeManifest(minimalManifest("safe-theme"));
  assert.equal(parsed.id, "safe-theme");
  assert.deepEqual(parsed.files.css, ["theme.css"]);
  assert.equal(parsed.stremioShellRange, ">=4.4.0 <=4.4.181");

  assert.throws(
    () => parseThemeManifest({ ...minimalManifest("bad"), files: { css: ["../evil.css"] } }),
    ThemeManifestError,
  );
  assert.throws(
    () => parseThemeManifest({ ...minimalManifest("bad"), files: { css: ["evil.js"] } }),
    ThemeManifestError,
  );
  assert.throws(
    () => parseThemeManifest({ ...minimalManifest("bad"), stremioShellRange: undefined }),
    ThemeManifestError,
  );
  assert.throws(
    () => parseThemeManifest({ ...minimalManifest("bad"), requires: ["bad"] }),
    ThemeManifestError,
  );
});

test("orders dependencies before dependents and detects cycles", () => {
  const manifests = new Map<string, ThemeManifest>([
    ["base", parseThemeManifest({ ...minimalManifest("base"), requires: ["dep"] })],
    ["dep", parseThemeManifest(minimalManifest("dep"))],
    ["a", parseThemeManifest({ ...minimalManifest("a"), requires: ["b"] })],
    ["b", parseThemeManifest({ ...minimalManifest("b"), requires: ["a"] })],
  ]);

  const resolved = resolveThemeOrder(["base"], manifests);
  assert.deepEqual(resolved.order, ["dep", "base"]);
  assert.deepEqual(resolved.issues, []);

  const cyclic = resolveThemeOrder(["a"], manifests);
  assert.deepEqual(cyclic.order, []);
  assert.match(cyclic.issues.join(" "), /dependency cycle/);
});

test("installs, enables, composes, disables and uninstalls themes reversibly", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-themes-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };

  try {
    const context = await writeThemeContext(
      { shellVersion: "4.4.181", uiBuild: "d81e11" },
      env,
    );
    assert.equal(context.status, "ok");

    const depSource = await writeThemePackage(
      root,
      "dep-theme",
      "html { --stremiox-dep: 1; }\n",
    );
    const baseSource = await writeThemePackage(
      root,
      "base-theme",
      "html { --stremiox-base: 1; }\n",
      { requires: ["dep-theme"] },
    );

    const depInstall = await installTheme({ source: depSource, env });
    const baseInstall = await installTheme({ source: baseSource, env });
    assert.equal(depInstall.status, "ok");
    assert.equal(baseInstall.status, "ok");

    const summaries = await listThemes(env);
    assert.equal(summaries.length, 2);
    assert.ok(summaries.every((theme) => theme.valid && theme.compatible));
    assert.equal(summaries.some((theme) => theme.enabled), false);

    const enabled = await enableTheme("base-theme", { env });
    assert.equal(enabled.status, "ok");
    assert.deepEqual(enabled.data?.enabledIds, ["dep-theme", "base-theme"]);
    assert.deepEqual((await readState(env)).enabledThemes, ["dep-theme", "base-theme"]);

    const composed = await composeEnabledThemeCss(env);
    assert.deepEqual(composed.issues, []);
    assert.deepEqual(composed.themeIds, ["dep-theme", "base-theme"]);
    assert.ok(
      composed.css.indexOf("--stremiox-dep") < composed.css.indexOf("--stremiox-base"),
      "dependencies must be composed before dependents",
    );

    const disabled = await disableTheme("base-theme", { env });
    assert.equal(disabled.status, "ok");
    assert.deepEqual(disabled.data?.changedIds, ["base-theme"]);
    assert.deepEqual((await readState(env)).enabledThemes, ["dep-theme"]);

    await enableTheme("base-theme", { env });
    const removed = await uninstallTheme("base-theme", { env });
    assert.equal(removed.status, "ok");
    assert.deepEqual((await readState(env)).enabledThemes, ["dep-theme"]);
    assert.equal((await listThemes(env)).length, 1);

    const removedDep = await uninstallTheme("dep-theme", { env });
    assert.equal(removedDep.status, "ok");
    assert.deepEqual((await readState(env)).enabledThemes, []);
    const trash = await readdir(path.join(root, "appdata", "StremioX", "themes", ".trash"));
    assert.equal(trash.length, 2);
  } finally {
    await cleanup(root);
  }
});

test("refuses incompatible, tampered and duplicate theme installs", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-themes-safety-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };

  try {
    await writeThemeContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);

    const oldSource = await writeThemePackage(root, "old-theme", "html {}\n", {
      stremioShellRange: "4.4.180",
    });
    const oldResult = await installTheme({ source: oldSource, env });
    assert.equal(oldResult.status, "incompatible");
    assert.match(oldResult.message, /requires Stremio/);

    const badHashSource = await writeThemePackage(root, "hash-theme", "html {}\n", {
      integrity: { "theme.css": "0".repeat(64) },
    });
    const badHashResult = await installTheme({ source: badHashSource, env });
    assert.equal(badHashResult.status, "incompatible");
    assert.match(badHashResult.message, /integrity mismatch/);

    const goodSource = await writeThemePackage(root, "good-theme", "html {}\n");
    const first = await installTheme({ source: goodSource, env });
    assert.equal(first.status, "ok");
    const duplicate = await installTheme({ source: goodSource, env });
    assert.equal(duplicate.status, "cancelled");
    assert.match(duplicate.message, /already installed/);
  } finally {
    await cleanup(root);
  }
});
