import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { listBackups } from "@stremiox/backup";
import { isFile } from "@stremiox/core";
import { queryShortcut, type StremioInstallation } from "@stremiox/detector";
import { applyPatch } from "../src/apply.js";
import { readActivePatch } from "../src/active.js";
import { managedLauncherPath } from "../src/launcher.js";
import { removePatch } from "../src/remove.js";
import { normalizeWebUiUrl, withWebUiUrl } from "../src/url.js";

const execFileAsync = promisify(execFile);
const WEBUI_URL = "http://127.0.0.1:43170/";

interface Fixture {
  root: string;
  env: NodeJS.ProcessEnv;
  installDirectory: string;
  executablePath: string;
}

async function makeFixture(): Promise<Fixture> {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-patcher-test-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APPDATA: path.join(root, "appdata"),
  };
  const installDirectory = path.join(root, "install");
  await mkdir(installDirectory, { recursive: true });
  const executablePath = path.join(installDirectory, "stremio.exe");
  await writeFile(executablePath, "fake stremio executable", "utf8");
  return { root, env, installDirectory, executablePath };
}

function installation(fixture: Fixture): StremioInstallation {
  return {
    root: fixture.installDirectory,
    executablePath: fixture.executablePath,
    serverPath: path.join(fixture.installDirectory, "server.js"),
    runtimePath: path.join(fixture.installDirectory, "stremio-runtime.exe"),
    installationId: "test-installation-id",
    version: "4.4.181",
    displayName: "Stremio",
    publisher: "Smart Code Ltd",
    sources: ["fixture"],
    confidence: "path-validated",
  };
}

async function cleanup(fixture: Fixture): Promise<void> {
  await rm(fixture.root, { recursive: true, force: true });
}

async function createShortcut(shortcutPath: string, targetPath: string, args: string): Promise<void> {
  const escapedPath = shortcutPath.replace(/'/g, "''");
  const escapedTarget = targetPath.replace(/'/g, "''");
  const escapedArgs = args.replace(/'/g, "''");
  const script = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut('${escapedPath}')
$shortcut.TargetPath = '${escapedTarget}'
$shortcut.Arguments = '${escapedArgs}'
$shortcut.Save()
`;
  await execFileAsync("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    script,
  ], { windowsHide: true });
}

test("normalizes only local http(s) web UI URLs", () => {
  assert.equal(normalizeWebUiUrl(WEBUI_URL), WEBUI_URL);
  assert.equal(normalizeWebUiUrl("file:///C:/evil"), undefined);
  assert.equal(normalizeWebUiUrl("https://example.com/"), undefined);
  assert.equal(
    withWebUiUrl("--existing=value", WEBUI_URL),
    `--existing=value --webui-url=${WEBUI_URL}`,
  );
});

test("applies and removes a managed launcher", async () => {
  const fixture = await makeFixture();
  try {
    const applied = await applyPatch({
      strategyId: "managed-launcher",
      env: fixture.env,
      installation: installation(fixture),
      webuiUrl: WEBUI_URL,
      confirmed: true,
      processRunning: async () => false,
    });

    assert.equal(applied.status, "ok");
    assert.ok(applied.data);
    const launcher = managedLauncherPath(fixture.env);
    assert.equal(await isFile(launcher), true);
    const contents = await readFile(launcher, "utf8");
    assert.match(contents, /stremio\.exe/);
    assert.match(contents, /--webui-url="?http:\/\/127\.0\.0\.1:43170\/"?/);
    assert.ok(await readActivePatch(fixture.env));

    const removed = await removePatch({
      env: fixture.env,
      confirmed: true,
      processRunning: async () => false,
    });
    assert.equal(removed.status, "ok");
    assert.equal(await isFile(launcher), false);
    assert.equal(await readActivePatch(fixture.env), undefined);
  } finally {
    await cleanup(fixture);
  }
});

test("apply requires confirmation", async () => {
  const fixture = await makeFixture();
  try {
    const result = await applyPatch({
      strategyId: "managed-launcher",
      env: fixture.env,
      installation: installation(fixture),
      webuiUrl: WEBUI_URL,
      confirmed: false,
      processRunning: async () => false,
    });
    assert.equal(result.status, "cancelled");
    assert.equal(await isFile(managedLauncherPath(fixture.env)), false);
  } finally {
    await cleanup(fixture);
  }
});

test("applies and removes shortcut arguments with backup", async () => {
  const fixture = await makeFixture();
  try {
    const shortcutPath = path.join(fixture.root, "Stremio.lnk");
    await createShortcut(shortcutPath, fixture.executablePath, "--existing=value");

    const applied = await applyPatch({
      strategyId: "shortcut-arguments",
      env: fixture.env,
      installation: installation(fixture),
      webuiUrl: WEBUI_URL,
      confirmed: true,
      processRunning: async () => false,
      shortcutPath,
    });

    assert.equal(applied.status, "ok");
    const afterApply = await queryShortcut(shortcutPath);
    assert.equal(afterApply.arguments, `--existing=value --webui-url=${WEBUI_URL}`);

    const removed = await removePatch({
      env: fixture.env,
      confirmed: true,
      processRunning: async () => false,
    });
    assert.equal(removed.status, "ok");
    const afterRemove = await queryShortcut(shortcutPath);
    assert.equal(afterRemove.arguments, "--existing=value");

    const backups = await listBackups({ env: fixture.env });
    assert.ok(backups.length >= 2);
  } finally {
    await cleanup(fixture);
  }
});
