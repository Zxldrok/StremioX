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
import {
  classifyAsset,
  getOrFetchAsset,
  isPinnedAssetRequest,
  validateSourceUrl,
  verifyCachedAsset,
} from "../src/assets.js";
import { createBackendResolver } from "../src/backend.js";
import { getCustomCssPath, getOverlayCacheDirectory } from "../src/paths.js";
import { patchShellHtml } from "../src/patch.js";
import { proxyToBackend } from "../src/proxy.js";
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
  assert.equal(validateSourceUrl("http://app.strem.io/shell-v4.4/"), undefined);
  assert.equal(
    validateSourceUrl("http://127.0.0.1:1234/shell/", { allowHttp: true }),
    "http://127.0.0.1:1234/shell/",
  );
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
  assert.equal(patched.markers.title, true);
  assert.ok(patched.html.indexOf("/stremiox/inject.css") > patched.html.indexOf("blob.js?ver=test"));
  assert.match(patched.html, /<title>StremioX<\/title>/);
  assert.doesNotMatch(patched.html, /<title>Stremio<\/title>/);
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
    if (req.method === "GET" && req.url === "/") {
      // Real Stremio answers the detection probe with a streamingServer redirect.
      res.writeHead(302, { location: "/?streamingServer=http%3A%2F%2F127.0.0.1%3A11470%2F" });
      res.end();
      return;
    }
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
      allowHttpSource: true,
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

test("requires a token on every control and injection endpoint", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-token-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  const token = "tok$en&'quoted";
  const upstream = await startFakeServer((req, res) => {
    if (req.url === "/shell-v4.4/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(SHELL_HTML);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  let handle: OverlayHandle | undefined;
  try {
    handle = createOverlayServer({
      host: "127.0.0.1",
      port: 0,
      sourceUrl: `${upstream.url}/shell-v4.4/`,
      uiBuild: "test",
      backendPort: null,
      env,
      token,
      allowHttpSource: true,
      showBadge: false,
    });
    await new Promise<void>((resolve, reject) => {
      handle?.server.once("error", reject);
      handle?.server.listen(0, "127.0.0.1", resolve);
    });
    const base = `http://127.0.0.1:${overlayPort(handle)}`;
    const endpoints = [
      { path: "/stremiox/health", ok: 200 },
      { path: "/stremiox/inject.css", ok: 200 },
      { path: "/stremiox/inject.js", ok: 200 },
      { path: "/stremiox/rendered", ok: 204 },
    ];

    for (const endpoint of endpoints) {
      assert.equal((await request(`${base}${endpoint.path}`)).status, 403);
      const byHeader = await request(`${base}${endpoint.path}`, {
        headers: { "x-stremiox-token": token },
      });
      assert.equal(byHeader.status, endpoint.ok);
      const byQuery = await request(
        `${base}${endpoint.path}?stremiox_token=${encodeURIComponent(token)}`,
      );
      assert.equal(byQuery.status, endpoint.ok);
    }

    const wrongToken = await request(`${base}/stremiox/health`, {
      headers: { "x-stremiox-token": "not-the-token" },
    });
    assert.equal(wrongToken.status, 403);

    const wrongMethod = await request(`${base}/stremiox/health`, {
      method: "POST",
      headers: { "x-stremiox-token": token },
    });
    assert.equal(wrongMethod.status, 405);

    const html = await request(
      `${base}/?streamingServer=${encodeURIComponent(`${base}/`)}`,
    );
    assert.equal(html.status, 200);
    assert.match(html.text, /\/stremiox\/inject\.css\?stremiox_token=/);
    assert.match(html.text, /\/stremiox\/inject\.js\?stremiox_token=/);
    assert.ok(
      handle.getState().lastRequests.every((entry) => !entry.url.includes("stremiox_token")),
      "request logs must not leak the control token",
    );
  } finally {
    if (handle) await handle.stop();
    await stopFakeServer(upstream.server);
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("rejects a backend target equal to the overlay port", async () => {
  let overlayPortValue = 0;
  const overlay = http.createServer((req, res) => {
    void proxyToBackend(req, res, {
      resolve: async () => ({ host: "127.0.0.1", port: overlayPortValue }),
    });
  });
  await new Promise<void>((resolve, reject) => {
    overlay.once("error", reject);
    overlay.listen(0, "127.0.0.1", resolve);
  });
  const address = overlay.address();
  if (!address || typeof address === "string") throw new Error("No overlay port");
  overlayPortValue = address.port;

  try {
    const result = await request(`http://127.0.0.1:${overlayPortValue}/settings`);
    assert.equal(result.status, 502);
    assert.equal(JSON.parse(result.text).error, "stremiox-backend-self-loop");
  } finally {
    await stopFakeServer(overlay);
  }
});

test("allows a distinct loopback alias on the overlay port (Stremio backend)", async () => {
  const backend = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, url: req.url }));
  });
  await new Promise<void>((resolve, reject) => {
    backend.once("error", reject);
    backend.listen(0, "127.0.0.2", resolve);
  });
  const address = backend.address();
  if (!address || typeof address === "string") throw new Error("No backend port");
  const port = address.port;
  const overlay = http.createServer((req, res) => {
    void proxyToBackend(
      req,
      res,
      { resolve: async () => ({ host: "127.0.0.2", port }) },
      { overlayHost: "127.0.0.1", overlayPort: port },
    );
  });
  await new Promise<void>((resolve, reject) => {
    overlay.once("error", reject);
    overlay.listen(port, "127.0.0.1", resolve);
  });

  try {
    const result = await request(`http://127.0.0.1:${port}/settings`);
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.text), { ok: true, url: "/settings" });
  } finally {
    await stopFakeServer(overlay);
    await stopFakeServer(backend);
  }
});

test("rejects a same-port loopback target when the overlay binds all interfaces", async () => {
  let overlayPortValue = 0;
  const overlay = http.createServer((req, res) => {
    void proxyToBackend(
      req,
      res,
      { resolve: async () => ({ host: "127.0.0.2", port: overlayPortValue }) },
      { overlayHost: "0.0.0.0", overlayPort: overlayPortValue },
    );
  });
  await new Promise<void>((resolve, reject) => {
    overlay.once("error", reject);
    overlay.listen(0, "127.0.0.1", resolve);
  });
  const address = overlay.address();
  if (!address || typeof address === "string") throw new Error("No overlay port");
  overlayPortValue = address.port;

  try {
    const result = await request(`http://127.0.0.1:${overlayPortValue}/settings`);
    assert.equal(result.status, 502);
    assert.equal(JSON.parse(result.text).error, "stremiox-backend-self-loop");
  } finally {
    await stopFakeServer(overlay);
  }
});

test("strips sensitive headers and forwards only safe headers to the backend", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-headers-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  const backend = await startFakeServer((req, res, requests) => {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(302, { location: "/?streamingServer=1" });
      res.end();
      return;
    }
    requests.push(JSON.stringify({ url: req.url, headers: req.headers }));
    const body = JSON.stringify({ ok: true });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(body);
  });
  const backendAddress = backend.server.address();
  if (!backendAddress || typeof backendAddress === "string") throw new Error("No backend port");

  let handle: OverlayHandle | undefined;
  try {
    handle = createOverlayServer({
      host: "127.0.0.1",
      port: 0,
      sourceUrl: "https://app.strem.io/shell-v4.4/",
      uiBuild: "test",
      backendPort: backendAddress.port,
      env,
      showBadge: false,
    });
    await new Promise<void>((resolve, reject) => {
      handle?.server.once("error", reject);
      handle?.server.listen(0, "127.0.0.1", resolve);
    });

    const result = await request(`http://127.0.0.1:${overlayPort(handle)}/echo`, {
      headers: {
        cookie: "session=secret",
        authorization: "Bearer secret",
        origin: "https://evil.example",
        referer: "https://evil.example/page",
        "x-forwarded-for": "203.0.113.9",
        "x-stremiox-token": "secret",
        accept: "application/json",
        "content-type": "text/plain",
      },
    });
    assert.equal(result.status, 200);
    assert.equal(backend.requests.length, 1);
    const observed = JSON.parse(backend.requests[0] ?? "{}") as {
      url: string;
      headers: Record<string, string>;
    };
    assert.equal(observed.url, "/echo");
    assert.equal(observed.headers.accept, "application/json");
    assert.equal(observed.headers["content-type"], "text/plain");
    for (const name of [
      "cookie",
      "authorization",
      "origin",
      "referer",
      "x-forwarded-for",
      "x-stremiox-token",
    ]) {
      assert.equal(observed.headers[name], undefined, `${name} must not be forwarded`);
    }
  } finally {
    if (handle) await handle.stop();
    await stopFakeServer(backend.server);
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("returns a 502 and closes the response on backend timeout or error", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-timeout-test-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  const backend = await startFakeServer((req, res) => {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(302, { location: "/?streamingServer=1" });
      res.end();
      return;
    }
    if (req.url === "/slow") return; // Intentionally never answer.
    if (req.url === "/fail") {
      req.socket.destroy();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const backendAddress = backend.server.address();
  if (!backendAddress || typeof backendAddress === "string") throw new Error("No backend port");

  let handle: OverlayHandle | undefined;
  try {
    handle = createOverlayServer({
      host: "127.0.0.1",
      port: 0,
      sourceUrl: "https://app.strem.io/shell-v4.4/",
      uiBuild: "test",
      backendPort: backendAddress.port,
      env,
      proxyTimeoutMs: 250,
      showBadge: false,
    });
    await new Promise<void>((resolve, reject) => {
      handle?.server.once("error", reject);
      handle?.server.listen(0, "127.0.0.1", resolve);
    });
    const base = `http://127.0.0.1:${overlayPort(handle)}`;

    const timedOut = await request(`${base}/slow`);
    assert.equal(timedOut.status, 502);
    assert.match(timedOut.text, /timed out/);

    const failed = await request(`${base}/fail`);
    assert.equal(failed.status, 502);
    assert.equal(JSON.parse(failed.text).error, "stremiox-backend-unavailable");
  } finally {
    if (handle) await handle.stop();
    await stopFakeServer(backend.server);
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
  }
});

test("validates the backend signature and coalesces concurrent detection", async () => {
  const stremio = await startFakeServer((req, res, requests) => {
    requests.push(req.url ?? "/");
    res.writeHead(302, { location: "/?streamingServer=http%3A%2F%2F127.0.0.1%3A11470%2F" });
    res.end();
  });
  const ordinary = await startFakeServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
  const stremioAddress = stremio.server.address();
  const ordinaryAddress = ordinary.server.address();
  if (!stremioAddress || typeof stremioAddress === "string") throw new Error("No stremio port");
  if (!ordinaryAddress || typeof ordinaryAddress === "string") throw new Error("No ordinary port");

  try {
    const resolver = createBackendResolver(stremioAddress.port, { cacheMs: 5000 });
    const [first, second] = await Promise.all([resolver.resolve(), resolver.resolve()]);
    assert.deepEqual(first, { host: "127.0.0.1", port: stremioAddress.port });
    assert.deepEqual(second, first);
    assert.equal(stremio.requests.filter((entry) => entry === "/").length, 1);

    const invalidResolver = createBackendResolver(ordinaryAddress.port, { cacheMs: 5000 });
    assert.equal(await invalidResolver.resolve(), undefined);
  } finally {
    await stopFakeServer(stremio.server);
    await stopFakeServer(ordinary.server);
  }
});

test("enforces asset hash, byte limits, quota and single-flight fetches", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-overlay-cache-test-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APPDATA: path.join(root, "appdata"),
    STREMIOX_OVERLAY_ASSET_MAX_BYTES: "64",
    STREMIOX_OVERLAY_CACHE_MAX_BYTES: "32",
  };
  const upstream = await startFakeServer((req, res, requests) => {
    requests.push(req.url ?? "/");
    if (req.url === "/shell-v4.4/images/a.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(Buffer.from("A".repeat(32)));
      return;
    }
    if (req.url === "/shell-v4.4/images/b.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(Buffer.from("B".repeat(32)));
      return;
    }
    if (req.url === "/shell-v4.4/images/c.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(Buffer.from("C".repeat(32)));
      return;
    }
    if (req.url === "/shell-v4.4/blob.js?ver=test") {
      res.writeHead(200, { "content-type": "application/javascript" });
      res.end(Buffer.from("X".repeat(100)));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const sourceUrl = `${upstream.url}/shell-v4.4/`;

  try {
    assert.equal(isPinnedAssetRequest(classifyAsset("/blob.js?ver=d81e11", "d81e11")!), true);
    assert.equal(isPinnedAssetRequest(classifyAsset("/blob.js?ver=test", "test")!), false);

    const assetA = classifyAsset("/images/a.png", "test")!;
    const assetB = classifyAsset("/images/b.png", "test")!;
    const assetC = classifyAsset("/images/c.png", "test")!;
    const first = await getOrFetchAsset(sourceUrl, assetA, env);
    assert.equal(first.fromCache, false);
    assert.equal(await verifyCachedAsset(assetA.cacheKey, env), true);

    const cacheDirectory = getOverlayCacheDirectory(env);
    await writeFile(path.join(cacheDirectory, `${assetA.cacheKey}.bin`), "corrupt");
    assert.equal(await verifyCachedAsset(assetA.cacheKey, env), false);
    const repaired = await getOrFetchAsset(sourceUrl, assetA, env);
    assert.equal(repaired.fromCache, false);
    assert.equal(await verifyCachedAsset(assetA.cacheKey, env), true);

    const [concurrentOne, concurrentTwo] = await Promise.all([
      getOrFetchAsset(sourceUrl, assetC, env),
      getOrFetchAsset(sourceUrl, assetC, env),
    ]);
    assert.equal(concurrentOne.fromCache, false);
    assert.equal(concurrentTwo.fromCache, false);
    assert.equal(
      upstream.requests.filter((entry) => entry === "/shell-v4.4/images/c.png").length,
      1,
    );

    await assert.rejects(
      () => getOrFetchAsset(sourceUrl, classifyAsset("/blob.js?ver=test", "test")!, env),
      /size limit/,
    );

    const second = await getOrFetchAsset(sourceUrl, assetB, env);
    assert.equal(second.fromCache, false);
    assert.equal(await verifyCachedAsset(assetA.cacheKey, env), false, "oldest entry is evicted");
    assert.equal(await verifyCachedAsset(assetB.cacheKey, env), true);
  } finally {
    await stopFakeServer(upstream.server);
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
  }
});
