import assert from "node:assert/strict";
import http, { type Server } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  enableExtension,
  installExtension,
  writeExtensionContext,
} from "@stremiox/extensions";
import { enableTheme, installTheme, writeThemeContext } from "@stremiox/themes";
import { classifyAsset, validateSourceUrl } from "../src/assets.js";
import { getCustomCssPath } from "../src/paths.js";
import { patchShellHtml } from "../src/patch.js";
import { createOverlayServer } from "../src/server.js";
import type { OverlayHandle } from "../src/types.js";

const SHELL_HTML = `<!doctype html><html><head><title>Stremio</title><link rel="stylesheet" href="blob.css?ver=test"><script src="blob.js?ver=test"></script></head><body><div id="app"></div></body></html>`;

interface FakeServer {
  server: Server;
  url: string;
  requests: string[];
}

async function startFakeServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, requests: string[]) => void,
): Promise<FakeServer> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => handler(req, res, requests));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No fake server port");
  return { server, url: `http://127.0.0.1:${address.port}`, requests };
}

async function stopFakeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

interface FetchResult {
  status: number;
  headers: Headers;
  bytes: Buffer;
  text: string;
}

async function request(url: string, init?: RequestInit): Promise<FetchResult> {
  const response = await fetch(url, init);
  const bytes = Buffer.from(await response.arrayBuffer());
  return {
    status: response.status,
    headers: response.headers,
    bytes,
    text: bytes.toString("utf8"),
  };
}

function overlayPort(handle: OverlayHandle): number {
  const address = handle.server.address();
  if (!address || typeof address === "string") throw new Error("No overlay port");
  return address.port;
}

test("validates source URLs and classifies only known shell assets", () => {
  assert.equal(validateSourceUrl("https://app.strem.io/shell-v4.4/"), "https://app.strem.io/shell-v4.4/");
  assert.equal(validateSourceUrl("file:///C:/evil"), undefined);
  assert.equal(classifyAsset("/", "test")?.kind, "html");
  assert.equal(classifyAsset("/blob.js?ver=test", "test")?.kind, "script");
  assert.equal(classifyAsset("/blob.css?ver=other", "test"), undefined);
  assert.equal(classifyAsset("/images/logo.png", "test")?.kind, "image");
  assert.equal(classifyAsset("/images/../secret", "test"), undefined);
});

test("patches the official shell HTML after the asset tags", () => {
  assert.throws(() => patchShellHtml("<html></html>", { uiBuild: "test", streamingServer: "http://127.0.0.1:11470/" }), /Unsupported shell UI assets/);
  const patched = patchShellHtml(SHELL_HTML, {
    uiBuild: "test",
    streamingServer: "http://127.0.0.1:11470/",
  });
  assert.equal(patched.markers.cssTag, true);
  assert.equal(patched.markers.jsTag, true);
  assert.ok(patched.html.indexOf("/stremiox/inject.css") > patched.html.indexOf("blob.js?ver=test"));
  assert.match(patched.html, /stremiox-overlay/);
});

test("serves patched UI, caches assets, and proxies Stremio server requests", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };

  const upstream = await startFakeServer((req, res, requests) => {
    requests.push(req.url ?? "/");
    if (req.url === "/shell-v4.4/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(SHELL_HTML);
    } else if (req.url === "/shell-v4.4/blob.js?ver=test") {
      res.writeHead(200, { "content-type": "application/javascript" });
      res.end("window.__STREMIOX_TEST_BLOB__ = true;");
    } else if (req.url === "/shell-v4.4/blob.css?ver=test") {
      res.writeHead(200, { "content-type": "text/css" });
      res.end("body { color: rgb(1, 2, 3); }");
    } else if (req.url === "/shell-v4.4/images/logo.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  const backend = await startFakeServer((req, res, requests) => {
    requests.push(`${req.method} ${req.url ?? "/"}`);
    const body = JSON.stringify({ path: req.url, method: req.method });
    res.writeHead(200, {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(body),
    });
    res.end(body);
  });

  const backendAddress = backend.server.address();
  if (!backendAddress || typeof backendAddress === "string") throw new Error("No backend port");

  let handle: OverlayHandle | undefined;
  try {
    handle = createOverlayServer({
      host: "127.0.0.1",
      port: 0,
      sourceUrl: `${upstream.url}/shell-v4.4/`,
      uiBuild: "test",
      backendPort: backendAddress.port,
      env,
      showBadge: true,
    });
    await new Promise<void>((resolve, reject) => {
      handle?.server.once("error", reject);
      handle?.server.listen(0, "127.0.0.1", resolve);
    });

    const port = overlayPort(handle);
    const base = `http://127.0.0.1:${port}`;

    const redirect = await request(`${base}/`, { redirect: "manual" });
    assert.equal(redirect.status, 302);
    const location = redirect.headers.get("location") ?? "";
    assert.match(decodeURIComponent(location), /streamingServer=http:\/\/127\.0\.0\.1:\d+\//);

    const html = await request(location.startsWith("/") ? `${base}${location}` : location);
    assert.equal(html.status, 200);
    assert.match(html.text, /\/stremiox\/inject\.css/);
    assert.match(html.text, /\/stremiox\/inject\.js/);
    assert.match(html.text, /blob\.js\?ver=test/);

    const script = await request(`${base}/blob.js?ver=test`);
    assert.equal(script.status, 200);
    assert.match(script.text, /__STREMIOX_TEST_BLOB__/);

    const style = await request(`${base}/blob.css?ver=test`);
    assert.equal(style.status, 200);
    assert.match(style.text, /color: rgb\(1, 2, 3\)/);

    const image = await request(`${base}/images/logo.png`);
    assert.equal(image.status, 200);
    assert.equal(image.bytes[0], 137);

    const injection = await request(`${base}/stremiox/inject.js`);
    assert.equal(injection.status, 200);
    assert.match(injection.text, /data-stremiox-overlay/);

    const health = await request(`${base}/stremiox/health`);
    assert.equal(health.status, 200);
    assert.equal((JSON.parse(health.text) as { status: string }).status, "running");

    await stopFakeServer(upstream.server);

    const cachedScript = await request(`${base}/blob.js?ver=test`);
    assert.equal(cachedScript.status, 200);
    assert.match(cachedScript.text, /__STREMIOX_TEST_BLOB__/);

    const proxied = await request(`${base}/settings`);
    assert.equal(proxied.status, 200);
    assert.deepEqual(JSON.parse(proxied.text), { path: "/settings", method: "GET" });
    assert.ok(backend.requests.includes("GET /settings"));
  } finally {
    if (handle) await handle.stop();
    await stopFakeServer(backend.server);
    if (upstream.server.listening) await stopFakeServer(upstream.server);
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("composes enabled theme CSS before custom CSS in the injection asset", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-theme-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  let handle: OverlayHandle | undefined;

  try {
    const context = await writeThemeContext(
      { shellVersion: "4.4.181", uiBuild: "test" },
      env,
    );
    assert.equal(context.status, "ok");

    const source = path.join(root, "source", "overlay-theme");
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(source, "manifest.json"),
      `${JSON.stringify({
        id: "overlay-theme",
        name: "Overlay Theme",
        version: "1.0.0",
        stremioShellRange: ">=4.4.0 <=4.4.181",
        stremioUiBuild: "test",
        files: { css: ["theme.css"] },
      }, null, 2)}\n`,
    );
    await writeFile(path.join(source, "theme.css"), "html { --stremiox-overlay-theme: 1; }\n");

    const installed = await installTheme({ source, env });
    assert.equal(installed.status, "ok");
    const enabled = await enableTheme("overlay-theme", { env });
    assert.equal(enabled.status, "ok");

    const customCss = getCustomCssPath(env);
    await mkdir(path.dirname(customCss), { recursive: true });
    await writeFile(customCss, "html { --stremiox-custom: 1; }\n");

    handle = createOverlayServer({
      host: "127.0.0.1",
      port: 0,
      sourceUrl: "https://app.strem.io/shell-v4.4/",
      uiBuild: "test",
      backendPort: null,
      env,
      showBadge: true,
    });
    await new Promise<void>((resolve, reject) => {
      handle?.server.once("error", reject);
      handle?.server.listen(0, "127.0.0.1", resolve);
    });
    const port = overlayPort(handle);
    const css = await request(`http://127.0.0.1:${port}/stremiox/inject.css`);
    assert.equal(css.status, 200);
    assert.match(css.text, /--stremiox-overlay-theme: 1/);
    assert.match(css.text, /--stremiox-custom: 1/);
    assert.ok(css.text.indexOf("--stremiox-overlay-theme") < css.text.indexOf("--stremiox-custom"));
  } finally {
    if (handle) await handle.stop();
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
  }
});

test("injects sandboxed extension runtime into the overlay JavaScript asset", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-extension-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  let handle: OverlayHandle | undefined;

  try {
    const context = await writeExtensionContext(
      { shellVersion: "4.4.181", uiBuild: "test" },
      env,
    );
    assert.equal(context.status, "ok");

    const source = path.join(root, "source", "badge-ext");
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(source, "manifest.json"),
      `${JSON.stringify({
        id: "badge-ext",
        name: "Badge Extension",
        version: "1.0.0",
        stremioShellRange: ">=4.4.0 <=4.4.181",
        stremioUiBuild: "test",
        permissions: ["badge"],
        entrypoint: "main.js",
        files: {},
      }, null, 2)}\n`,
    );
    await writeFile(
      path.join(source, "main.js"),
      "StremioX.on('ui-ready', function () { StremioX.setBadgeText('SX'); });\n",
    );

    const installed = await installExtension({ source, env });
    assert.equal(installed.status, "ok");
    const enabled = await enableExtension("badge-ext", { env });
    assert.equal(enabled.status, "ok");

    handle = createOverlayServer({
      host: "127.0.0.1",
      port: 0,
      sourceUrl: "https://app.strem.io/shell-v4.4/",
      uiBuild: "test",
      backendPort: null,
      env,
      showBadge: true,
    });
    await new Promise<void>((resolve, reject) => {
      handle?.server.once("error", reject);
      handle?.server.listen(0, "127.0.0.1", resolve);
    });
    const port = overlayPort(handle);
    const script = await request(`http://127.0.0.1:${port}/stremiox/inject.js`);
    assert.equal(script.status, 200);
    assert.match(script.text, /sandbox/);
    assert.match(script.text, /Content-Security-Policy/);
    assert.match(script.text, /badge-ext/);
    assert.match(script.text, /setBadgeText/);
    assert.doesNotThrow(() => new Function(script.text));
  } finally {
    if (handle) await handle.stop();
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
  }
});
