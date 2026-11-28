import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { classifyAsset, getOrFetchAsset, validateSourceUrl } from "./assets.js";
import { createBackendResolver, type BackendTarget } from "./backend.js";
import { loadCustomization } from "./customization.js";
import { patchShellHtml } from "./patch.js";
import { proxyToBackend } from "./proxy.js";
import type {
  OverlayConfig,
  OverlayHandle,
  OverlayRequestLog,
  OverlayRuntimeState,
} from "./types.js";

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

function sendText(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
  cacheControl: string,
): void {
  res.writeHead(status, {
    "content-type": contentType,
    "content-length": typeof body === "string" ? Buffer.byteLength(body) : body.length,
    "cache-control": cacheControl,
  });
  res.end(body);
}

export function createOverlayServer(config: OverlayConfig): OverlayHandle {
  const candidateSourceUrl = validateSourceUrl(config.sourceUrl);
  if (!candidateSourceUrl) {
    throw new Error("Overlay source URL must be an http(s) URL without credentials");
  }
  const sourceUrl: string = candidateSourceUrl;

  const backend = createBackendResolver(config.backendPort);
  const startedAt = new Date().toISOString();
  const logs: OverlayRequestLog[] = [];
  let requestCount = 0;
  let activeBackend: BackendTarget | undefined;
  let stopping = false;

  function actualPort(): number {
    const address = server.address();
    return address && typeof address === "object" ? address.port : config.port;
  }

  function streamingServerUrl(): string {
    return `http://127.0.0.1:${actualPort()}/`;
  }

  function record(kind: OverlayRequestLog["kind"], req: IncomingMessage): void {
    requestCount += 1;
    logs.push({
      at: new Date().toISOString(),
      method: req.method ?? "GET",
      url: req.url ?? "/",
      kind,
    });
    if (logs.length > 60) logs.shift();
  }

  function tokenMatches(req: IncomingMessage): boolean {
    if (!config.token) return true;
    return req.headers["x-stremiox-token"] === config.token;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = parsed.pathname;

    if (pathname === "/stremiox/health") {
      record("control", req);
      if (!tokenMatches(req)) {
        sendJson(res, 403, { error: "invalid-token" });
        return;
      }
      activeBackend = await backend.resolve();
      sendJson(res, 200, getState());
      return;
    }

    if (pathname === "/stremiox/shutdown" && req.method === "POST") {
      record("control", req);
      if (!tokenMatches(req)) {
        sendJson(res, 403, { error: "invalid-token" });
        return;
      }
      sendJson(res, 200, { stopping: true });
      setImmediate(() => {
        void stop();
      });
      return;
    }

    if (pathname === "/stremiox/rendered") {
      record("injection", req);
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === "/stremiox/inject.css" || pathname === "/stremiox/inject.js") {
      record("injection", req);
      const customization = await loadCustomization(config.env, config.showBadge);
      if (pathname.endsWith(".css")) {
        sendText(res, 200, "text/css; charset=utf-8", customization.css, "no-store");
      } else {
        sendText(
          res,
          200,
          "application/javascript; charset=utf-8",
          customization.js,
          "no-store",
        );
      }
      return;
    }

    if (pathname === "/") {
      if (!parsed.searchParams.has("streamingServer")) {
        record("html", req);
        parsed.searchParams.set("streamingServer", streamingServerUrl());
        res.writeHead(302, {
          location: `${parsed.pathname}${parsed.search}`,
          "cache-control": "no-store",
        });
        res.end();
        return;
      }

      record("html", req);
      const asset = classifyAsset("/", config.uiBuild);
      if (!asset) throw new Error("Could not classify the shell HTML request");
      const served = await getOrFetchAsset(sourceUrl, asset, config.env);
      const patched = patchShellHtml(served.bytes.toString("utf8"), {
        uiBuild: config.uiBuild,
        streamingServer: streamingServerUrl(),
      });
      sendText(res, 200, "text/html; charset=utf-8", patched.html, "no-store");
      return;
    }

    const asset = classifyAsset(`${pathname}${parsed.search}`, config.uiBuild);
    if (asset) {
      record("asset", req);
      const served = await getOrFetchAsset(sourceUrl, asset, config.env);
      const cacheControl =
        asset.kind === "html"
          ? "no-store"
          : asset.kind === "image" || asset.kind === "icon"
            ? "public, max-age=86400"
            : "public, max-age=31536000, immutable";
      sendText(res, 200, served.contentType, served.bytes, cacheControl);
      return;
    }

    record("proxy", req);
    activeBackend = await backend.resolve();
    await proxyToBackend(req, res, backend);
  }

  function getState(): OverlayRuntimeState {
    return {
      status: "running",
      host: config.host,
      port: actualPort(),
      sourceUrl,
      uiBuild: config.uiBuild,
      backendPort: config.backendPort,
      activeBackendPort: activeBackend?.port ?? null,
      activeBackendHost: activeBackend?.host ?? null,
      startedAt,
      pid: process.pid,
      requestCount,
      lastRequests: [...logs],
    };
  }

  const server = http.createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      record("error", req);
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: "overlay-error",
          message: error instanceof Error ? error.message : String(error),
        });
      } else {
        res.end();
      }
    });
  });

  async function stop(): Promise<void> {
    if (stopping) return;
    stopping = true;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      server.close(finish);
      server.closeAllConnections?.();
      setTimeout(finish, 1000).unref();
    });
  }

  return { server, stop, getState };
}
