import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashText, readState, writeState } from "@stremiox/core";
import {
  composeEnabledThemeCss,
  installTheme,
  integrityCoverage,
  isSafeThemeId,
  listThemes,
  parseThemeManifest,
  sanitizeCss,
  verifyInstalledThemeIntegrity,
  writeThemeContext,
  type ThemeManifest,
} from "../src/index.js";

async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
}

function manifest(id: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: `Theme ${id}`,
    version: "1.0.0",
    stremioShellRange: ">=4.4.0 <=4.4.181",
    files: { css: ["theme.css"] },
  };
}

async function writePackage(
  root: string,
  id: string,
  css: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const source = path.join(root, "source", id);
  await mkdir(source, { recursive: true });
  const value = {
    ...manifest(id),
    integrity: { "theme.css": await hashText(css) },
    ...overrides,
  };
  await writeFile(path.join(source, "manifest.json"), JSON.stringify(value));
  await writeFile(path.join(source, "theme.css"), css);
  return source;
}

test("rejects ids with trailing dots/spaces and reserved Windows segments", () => {
  for (const id of ["theme.", "theme ", "con.theme", "theme.nul", "lpt1.theme", "aux"]) {
    assert.equal(isSafeThemeId(id), false, id);
    assert.throws(() => parseThemeManifest(manifest(id)), undefined, id);
  }
  for (const id of ["theme", "my.theme-1", "x_con"]) {
    assert.equal(isSafeThemeId(id), true, id);
  }
  assert.throws(() => parseThemeManifest({
    ...manifest("theme"),
    files: { css: ["assets/con/theme.css"] },
  }));
  assert.throws(() => parseThemeManifest({
    ...manifest("theme"),
    files: { css: ["nul.theme.css"] },
  }));
});

test("sanitizes @import and network url() while keeping local CSS and order", () => {
  const input = [
    "@import url('https://cdn.example.com/x.css');",
    "@IMPORT 'http://cdn.example.com/y.css';",
    ".a { background: url(https://evil.example/pixel.png); }",
    ".b { background: url(//evil.example/pixel.png); }",
    ".c { background: url(data:image/png;base64,AAAA); }",
    ".d { background: url(assets/local.png); }",
    "/* @import url(http://comment.example/x.css); */",
    ".e { content: '@import url(http://string.example/x.css);'; }",
  ].join("\n");
  const output = sanitizeCss(input);
  assert.match(output, /blocked @import/);
  assert.doesNotMatch(output, /https:\/\/cdn\.example\.com/);
  assert.doesNotMatch(output, /http:\/\/cdn\.example\.com/);
  assert.doesNotMatch(output, /evil\.example/);
  assert.match(output, /url\(data:image\/png;base64,AAAA\)/);
  assert.match(output, /url\(assets\/local\.png\)/);
  assert.match(output, /comment\.example/);
  assert.match(output, /string\.example/);
  assert.ok(output.indexOf(".a {") < output.indexOf(".e {"), "order must be preserved");
  assert.match(output, /about:invalid/);
});

test("rejects symlinked and hardlinked package files at install time", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-theme-links-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeThemeContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const outside = path.join(root, "outside.css");
    await writeFile(outside, "html { --outside: 1; }\n");

    const symlinkSource = await writePackage(root, "link-theme", "html {}\n");
    let symlinkAvailable = true;
    try {
      await rm(path.join(symlinkSource, "theme.css"));
      await symlink(outside, path.join(symlinkSource, "theme.css"));
    } catch (error) {
      symlinkAvailable = false;
      t.diagnostic(`symlinks unavailable in this environment: ${String(error)}`);
    }
    if (symlinkAvailable) {
      const symlinkResult = await installTheme({ source: symlinkSource, env });
      assert.equal(symlinkResult.status, "incompatible");
      assert.match(symlinkResult.message, /symbolic link/);
    }

    const hardSource = await writePackage(root, "hard-theme", "html {}\n");
    await link(path.join(hardSource, "theme.css"), path.join(hardSource, "extra.css"));
    const hardResult = await installTheme({
      source: hardSource,
      env,
    });
    assert.equal(hardResult.status, "incompatible");
    assert.match(hardResult.message, /hard link/);
  } finally {
    await cleanup(root);
  }
});

test("integrity helpers expose missing hashes and verify installed files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-theme-integrity-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeThemeContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const css = "html { --color: red; }\n";
    const source = await writePackage(root, "integrity-theme", css);
    const parsed = parseThemeManifest(manifest("integrity-theme")) as ThemeManifest;
    const coverage = integrityCoverage(parsed);
    assert.equal(coverage.complete, false);
    assert.deepEqual(coverage.missingHashes, ["theme.css"]);

    const installed = await installTheme({ source, env });
    assert.equal(installed.status, "ok");
    const report = await verifyInstalledThemeIntegrity("integrity-theme", env);
    assert.equal(report.complete, true);
    assert.equal(report.valid, true);
    assert.deepEqual(report.issues, []);

    await writeFile(path.join(installed.data!.path, "theme.css"), "html { --color: blue; }\n");
    const tampered = await verifyInstalledThemeIntegrity("integrity-theme", env);
    assert.equal(tampered.valid, false);
    assert.match(tampered.issues.join(" "), /integrity mismatch/);

    const summaries = await listThemes(env);
    assert.equal(summaries[0]?.valid, false);
  } finally {
    await cleanup(root);
  }
});

test("composition degrades one invalid theme without dropping valid ones", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-theme-degrade-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeThemeContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const goodCss = "html { --good: 1; }\n";
    const badCss = "html { --bad: 1; }\n";
    const goodSource = await writePackage(root, "good-theme", goodCss);
    const badSource = await writePackage(root, "bad-theme", badCss);
    assert.equal((await installTheme({ source: goodSource, env })).status, "ok");
    assert.equal((await installTheme({ source: badSource, env })).status, "ok");
    await writeState({ enabledThemes: ["bad-theme", "good-theme"] }, env);

    // Break only the bad package's file after installation.
    await writeFile(path.join(root, "appdata", "StremioX", "themes", "bad-theme", "theme.css"), "html {}\n");

    const composed = await composeEnabledThemeCss(env);
    assert.deepEqual(composed.themeIds, ["good-theme"]);
    assert.match(composed.css, /--good/);
    assert.doesNotMatch(composed.css, /--bad/);
    assert.ok(composed.issues.some((issue) => issue.includes("bad-theme")));
    assert.deepEqual((await readState(env)).enabledThemes, ["good-theme"]);
  } finally {
    await cleanup(root);
  }
});
