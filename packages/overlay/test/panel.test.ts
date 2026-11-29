import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http, { type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { atomicWriteJson, hashText } from "@stremiox/core";
import {
  getCatalogPath,
  getMarketplaceHome,
  getMarketplaceStoragePaths,
  getPackageDirectory,
  listSources,
} from "@stremiox/marketplace";
import { writeExtensionContext } from "@stremiox/extensions";
import { writeThemeContext } from "@stremiox/themes";
import { loadCustomization } from "../src/customization.js";
import { ensureDirectory } from "@stremiox/core";
import { getOverlayHome } from "../src/paths.js";
import { createOverlayServer } from "../src/server.js";
import type { OverlayHandle } from "../src/types.js";

const TOKEN = "panel-test-token";
const SHELL_HTML = `<!doctype html><html><head><title>Stremio</title><link rel="stylesheet" href="blob.css?ver=test-build"><script src="blob.js?ver=test-build"></script></head><body><div id="app"></div></body></html>`;
const SHELL_BUNDLE = `E.exports={displayName:"Stremio",name:"stremio",version:"4.4.183",website:"https://www.stremio.com"}`;

type PackageKind = "theme" | "extension";

function envFor(root: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    APPDATA: path.join(root, "appdata"),
    LOCALAPPDATA: path.join(root, "localappdata"),
  };
}

async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
    () => undefined,
  );
}

async function stopServer(server: Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

function portOf(handle: OverlayHandle): number {
  const address = handle.server.address();
  if (!address || typeof address === "string") throw new Error("No overlay port");
  return address.port;
}

async function api(
  base: string,
  route: string,
  init: RequestInit = {},
): Promise<{ status: number; payload: any }> {
  const headers = new Headers(init.headers);
  headers.set("x-stremiox-token", TOKEN);
  const response = await fetch(`${base}/stremiox/api/${route}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const text = await response.text();
  return { status: response.status, payload: text ? JSON.parse(text) : {} };
}

async function post(
  base: string,
  route: string,
  body: Record<string, unknown> = {},
): Promise<{ status: number; payload: any }> {
  return api(base, route, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function writeFixture(
  env: NodeJS.ProcessEnv,
  kind: PackageKind,
  id: string,
): Promise<void> {
  const version = "1.0.0";
  const directory = getPackageDirectory(kind, id, version, env);
  await mkdir(path.join(directory, "screenshots"), { recursive: true });

  const screenshot = "fake-png-bytes";
  const style = `html { --stremiox-panel-${id}: 1; }\n`;
  const entryPoint = `export function init() { return '${id}'; }\n`;
  const files: Record<string, string> = { "screenshots/preview.png": screenshot };
  files[kind === "theme" ? "theme.css" : "main.js"] = kind === "theme" ? style : entryPoint;

  const integrity: Record<string, string> = {};
  for (const [relative, contents] of Object.entries(files)) {
    integrity[relative] = await hashText(contents);
    await writeFile(path.join(directory, ...relative.split("/")), contents);
  }

  const manifestBase: Record<string, unknown> = {
    schemaVersion: 1,
    id,
    name: `Panel ${id}`,
    version,
    author: "Tester",
    description: `Fixture ${id}`,
    stremioShellRange: ">=4.4.0 <=4.5.0",
    stremioUiBuild: "test-build",
    files: kind === "theme" ? { css: ["theme.css"], assets: [] } : { css: [], assets: [] },
    requires: [],
    integrity: Object.fromEntries(
      Object.entries(integrity).filter(([name]) => name !== "screenshots/preview.png"),
    ),
  };
  if (kind === "extension") {
    Object.assign(manifestBase, {
      permissions: ["notice"],
      entrypoint: "main.js",
    });
  }
  await atomicWriteJson(path.join(directory, "manifest.json"), manifestBase);

  let existingEntries: unknown[] = [];
  try {
    const existing = JSON.parse(await readFile(getCatalogPath(env), "utf8")) as {
      entries?: unknown[];
    };
    existingEntries = Array.isArray(existing.entries) ? existing.entries : [];
  } catch {
    existingEntries = [];
  }

  await atomicWriteJson(getCatalogPath(env), {
    version: 1,
    name: "Panel test catalog",
    updatedAt: "2026-01-01T00:00:00.000Z",
    entries: [
      ...existingEntries,
      {
        kind,
        id,
        name: `Panel ${id}`,
        version,
        author: "Tester",
        description: `Fixture ${id}`,
        publisher: "Local Test",
        license: "MIT",
        homepage: "https://example.invalid/panel",
        category: kind === "theme" ? "appearance" : "utility",
        changelog: "Initial release",
        publishedAt: "2026-01-01T00:00:00.000Z",
        size: Object.values(files).reduce((sum, value) => sum + Buffer.byteLength(value), 0),
        trust: "local",
        screenshots: ["screenshots/preview.png"],
        integrity,
        compatibility: {
          stremioShellRange: ">=4.4.0 <=4.5.0",
          stremioUiBuild: "test-build",
          serverHash: null,
        },
        dependencies: [],
        source: `packages/${kind}/${id}@${version}`,
        localDirectory: null,
      },
    ],
  });

  await atomicWriteJson(path.join(getMarketplaceHome(env), "installed.json"), {
    version: 1,
    context: {
      version: 1,
      shellVersion: "4.4.181",
      uiBuild: "test-build",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    packages: [],
  });
  await writeThemeContext({ shellVersion: "4.4.181", uiBuild: "test-build" }, env);
  await writeExtensionContext({ shellVersion: "4.4.181", uiBuild: "test-build" }, env);
}

async function startOverlay(env: NodeJS.ProcessEnv): Promise<OverlayHandle> {
  const upstream = http.createServer((req, res) => {
    const isBundle = (req.url ?? "").includes("blob.js?ver=test-build");
    res.writeHead(200, { "content-type": isBundle ? "text/javascript" : "text/html" });
    res.end(isBundle ? SHELL_BUNDLE : SHELL_HTML);
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("No upstream port");
  const upstreamUrl = `http://127.0.0.1:${address.port}/shell-v4.4/`;

  const handle = createOverlayServer({
    host: "127.0.0.1",
    port: 0,
    sourceUrl: upstreamUrl,
    uiBuild: "test-build",
    backendPort: null,
    env,
    token: TOKEN,
    allowHttpSource: true,
    showBadge: false,
  });
  await new Promise<void>((resolve, reject) => {
    handle.server.once("error", reject);
    handle.server.listen(0, "127.0.0.1", resolve);
  });
  (handle as OverlayHandle & { upstream?: Server }).upstream = upstream;
  return handle;
}

async function stopOverlay(handle: OverlayHandle): Promise<void> {
  const upstream = (handle as OverlayHandle & { upstream?: Server }).upstream;
  await handle.stop();
  if (upstream) await stopServer(upstream);
}

test("injects the integrated panel while preserving customization layers", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-panel-injection-"));
  const env = envFor(root);
  try {
    await ensureDirectory(getOverlayHome(env));
    await writeFile(path.join(getOverlayHome(env), "custom.css"), ".custom-panel-layer { color: red; }");
    await writeFile(path.join(getOverlayHome(env), "custom.js"), "window.__PANEL_CUSTOM__ = true;");

    const assets = await loadCustomization(env, false, TOKEN);
    assert.match(assets.css, /#stremiox-launcher/);
    assert.match(assets.css, /#stremiox-panel/);
    assert.match(assets.css, /html\[data-stremiox-overlay="1"\] body #topbar \.logo img/);
    assert.match(assets.css, /data:image\/png;base64,iVBORw0KGgo/);
    assert.match(assets.css, /html\[data-stremiox-overlay="1"\] #stremiox-launcher/);
    assert.ok((assets.css.match(/data:image\/png;base64,iVBORw0KGgo/g) ?? []).length >= 2);
    assert.match(assets.css, /\.custom-panel-layer/);
    assert.match(assets.js, /stremiox-launcher/);
    assert.match(assets.js, /id: 'stremiox-launcher'[\s\S]{0,180}aria-label': 'Ouvrir StremioX'/);
    assert.match(assets.js, /document\.title = 'StremioX'/);
    assert.doesNotMatch(assets.js, /text: 'SX'/);
    assert.match(assets.js, /x-stremiox-token/);
    assert.match(assets.js, /marketplace\/install/);
    assert.match(assets.js, /shiftKey/);
    assert.match(assets.js, /Galerie d/);
    assert.match(assets.js, /api\('doctor'\)/);
    assert.match(assets.js, /featured/);
    assert.match(assets.js, /La communauté StremioX/);
    assert.match(assets.js, /Espace créateur/);
    assert.match(assets.js, /marketplace\/creator/);
    assert.match(assets.js, /sx-store-grid/);
    assert.match(assets.js, /sx-detail-art/);
    assert.match(assets.js, /sx-permission/);
    assert.match(assets.js, /Nouveautés/);
    assert.match(assets.js, /Installés/);
    assert.match(assets.js, /window\.__PANEL_CUSTOM__/);
    assert.doesNotThrow(() => new Function(assets.js));
    assert.doesNotMatch(assets.js, /note\s*\/\s*5|téléchargements\s*:\s*\d/i);
    assert.ok(assets.js.indexOf("stremiox-launcher") < assets.js.indexOf("__PANEL_CUSTOM__"));
  } finally {
    await cleanup(root);
  }
});

test("serves panel APIs through the token guard and real marketplace operations", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-panel-api-"));
  const env = envFor(root);
  await writeFixture(env, "theme", "panel-theme");
  await writeFixture(env, "extension", "panel-extension");

  let handle: OverlayHandle | undefined;
  try {
    handle = await startOverlay(env);
    const base = `http://127.0.0.1:${portOf(handle)}`;

    const denied = await fetch(`${base}/stremiox/api/state`);
    assert.equal(denied.status, 403);
    assert.equal((await denied.json() as { error: string }).error, "invalid-token");

    const state = await api(base, "state");
    assert.equal(state.status, 200, state.payload.message);
    assert.equal(state.payload.status, "ok");
    assert.equal(state.payload.data.overlay.status, "running");
    assert.deepEqual(state.payload.data.activeThemes, []);

    const marketplace = await api(base, "marketplace");
    assert.equal(marketplace.status, 200);
    assert.equal(marketplace.payload.data.entries.length, 2);

    const details = await api(base, "marketplace/details?id=panel-theme");
    assert.equal(details.status, 200, details.payload.message);
    assert.equal(details.payload.data.entry.id, "panel-theme");
    assert.deepEqual(details.payload.data.compatibilityIssues, []);

    const creator = await api(base, "marketplace/creator");
    assert.equal(creator.status, 200, creator.payload.message);
    assert.equal(creator.payload.data.manifestFile, "stremiox.json");
    assert.match(creator.payload.data.links.submit, /StremioX-Marketplace\/pulls/);

    const media = await fetch(`${base}/stremiox/api/marketplace/media?id=panel-theme&index=0`, {
      headers: { "x-stremiox-token": TOKEN },
    });
    assert.equal(media.status, 200);
    assert.match(media.headers.get("content-type") ?? "", /^image\/png/);
    assert.equal(Buffer.from(await media.arrayBuffer()).toString("utf8"), "fake-png-bytes");

    const installedTheme = await post(base, "marketplace/install", { id: "panel-theme" });
    assert.equal(installedTheme.status, 200, installedTheme.payload.message);
    assert.equal(installedTheme.payload.status, "ok");

    const enabledTheme = await post(base, "themes/enable", { id: "panel-theme" });
    assert.equal(enabledTheme.status, 200, enabledTheme.payload.message);
    const themes = await api(base, "themes");
    assert.equal(themes.payload.data.find((item: any) => item.id === "panel-theme").enabled, true);

    const preview = await api(base, "themes/preview?id=panel-theme");
    assert.equal(preview.status, 200, preview.payload.message);
    assert.match(preview.payload.data.css, /--stremiox-panel-panel-theme/);

    const disabledTheme = await post(base, "themes/disable", { id: "panel-theme" });
    assert.equal(disabledTheme.status, 200, disabledTheme.payload.message);
    const removedTheme = await post(base, "themes/remove", { id: "panel-theme" });
    assert.equal(removedTheme.status, 200, removedTheme.payload.message);
    const themesAfterRemoval = await api(base, "themes");
    assert.equal(themesAfterRemoval.payload.data.some((item: any) => item.id === "panel-theme"), false);

    const installedExtension = await post(base, "marketplace/install", { id: "panel-extension" });
    assert.equal(installedExtension.status, 200, installedExtension.payload.message);
    const enabledExtension = await post(base, "extensions/enable", { id: "panel-extension" });
    assert.equal(enabledExtension.status, 200, enabledExtension.payload.message);
    const extensions = await api(base, "extensions");
    assert.equal(extensions.payload.data.find((item: any) => item.id === "panel-extension").enabled, true);
    const disabledExtension = await post(base, "extensions/disable", { id: "panel-extension" });
    assert.equal(disabledExtension.status, 200, disabledExtension.payload.message);
    const removedExtension = await post(base, "extensions/remove", { id: "panel-extension" });
    assert.equal(removedExtension.status, 200, removedExtension.payload.message);
    const extensionsAfterRemoval = await api(base, "extensions");
    assert.equal(extensionsAfterRemoval.payload.data.some((item: any) => item.id === "panel-extension"), false);

    const updates = await api(base, "updates");
    assert.equal(updates.status, 200, updates.payload.message);
    assert.equal(updates.payload.status, "ok");

    const settings = await api(base, "settings");
    assert.equal(settings.status, 200, settings.payload.message);
    assert.equal(settings.payload.data.overlay.showBadge, false);
    assert.deepEqual(settings.payload.data.storage, getMarketplaceStoragePaths(env));
    assert.ok(settings.payload.data.audit.length > 0);

    const about = await api(base, "about");
    assert.equal(about.status, 200, about.payload.message);
    assert.match(about.payload.data.repository, /Zxldrok\/StremioX/);

    const doctor = await api(base, "doctor");
    assert.equal(doctor.status, 200, doctor.payload.message);
    assert.equal(doctor.payload.status, "ok");
    assert.equal(doctor.payload.data.mode, "offline");
    assert.ok(doctor.payload.data.checks.some((check: any) => check.id === "overlay" && check.status === "pass"));
    assert.ok(!JSON.stringify(doctor.payload).includes(TOKEN));

    const addedSource = await post(base, "settings/sources/add-default");
    assert.equal(addedSource.status, 200, addedSource.payload.message);
    const sourceList = await listSources(env);
    assert.equal(sourceList.status, "ok");
    const sourceName = sourceList.data?.[0]?.name;
    assert.ok(sourceName);
    const unconfirmedRemoval = await post(base, "settings/sources/remove", { name: sourceName });
    assert.equal(unconfirmedRemoval.status, 400);
    assert.equal(unconfirmedRemoval.payload.status, "cancelled");
    assert.match(unconfirmedRemoval.payload.message, /explicit confirmation/);

    const removedSource = await post(base, "settings/sources/remove", { name: sourceName, confirmed: true });
    assert.equal(removedSource.status, 200, removedSource.payload.message);

    const unknown = await api(base, "does-not-exist");
    assert.equal(unknown.status, 404);
  } finally {
    if (handle) await stopOverlay(handle);
    await cleanup(root);
  }
});
