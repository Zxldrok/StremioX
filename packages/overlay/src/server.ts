import { createHash, timingSafeEqual } from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import net from "node:net";
import {
  classifyAsset,
  getOrFetchAsset,
  isPinnedAssetRequest,
  validateSourceUrl,
} from "./assets.js";
import { createBackendResolver, type BackendTarget } from "./backend.js";
import { loadCustomization } from "./customization.js";
import { createPanelApi } from "./panel-api.js";
import { patchShellHtml } from "./patch.js";
import { proxyToBackend } from "./proxy.js";
import {
  isOverlayRuntimeState,
  type OverlayConfig,
  type OverlayHandle,
  type OverlayRequestLog,
  type OverlayRuntimeState,
} from "./types.js";

const INJECTION_CSP =
  "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; img-src 'self' data:";
const MAX_API_BODY_BYTES = 64 * 1024;

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += bytes.length;
    if (total > MAX_API_BODY_BYTES) throw new Error("API request body is too large");
    chunks.push(bytes);
  }
  if (total === 0) return {};
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("API request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

function securityHeaders(): Record<string, string> {
  return {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    ...securityHeaders(),
  });
  res.end(body);
}

function sendText(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
  cacheControl: string,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "content-type": contentType,
    "content-length": typeof body === "string" ? Buffer.byteLength(body) : body.length,
    "cache-control": cacheControl,
    ...securityHeaders(),
    ...extraHeaders,
  });
  res.end(body);
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "localhost") return true;
  const family = net.isIP(normalized);
  if (family === 4) return normalized.startsWith("127.");
  if (family === 6) return normalized === "::1" || normalized === "0:0:0:0:0:0:0:1";
  return false;
}

function sanitizeUrl(raw: string): string {
  try {
    const parsed = new URL(raw, "http://127.0.0.1");
    if (parsed.searchParams.has("stremiox_token")) {
      parsed.searchParams.delete("stremiox_token");
      return `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // Keep the original value if it cannot be parsed.
  }
  return raw;
}

function tokenDigest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function createOverlayServer(config: OverlayConfig): OverlayHandle {
  if (!isLoopbackHost(config.host) && config.allowNonLoopbackHost !== true) {
    throw new Error("Non-loopback overlay hosts require allowNonLoopbackHost opt-in");
  }
  const candidateSourceUrl = validateSourceUrl(config.sourceUrl, {
    allowHttp: config.allowHttpSource === true,
  });
  if (!candidateSourceUrl) {
    throw new Error("Overlay source URL must be an https URL without credentials");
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
      url: sanitizeUrl(req.url ?? "/"),
      kind,
    });
    if (logs.length > 60) logs.shift();
  }

  function tokenMatches(req: IncomingMessage, parsed: URL): boolean {
    if (!config.token) return true;
    const candidates: string[] = [];
    const header = req.headers["x-stremiox-token"];
    if (typeof header === "string") candidates.push(header);
    else if (Array.isArray(header)) candidates.push(...header);
    const query = parsed.searchParams.get("stremiox_token");
    if (query !== null) candidates.push(query);
    if (candidates.length === 0) return false;

    const expected = tokenDigest(config.token);
    return candidates.some((candidate) => timingSafeEqual(expected, tokenDigest(candidate)));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = parsed.pathname;

    if (pathname.startsWith("/stremiox/")) {
      record("control", req);
      if (!tokenMatches(req, parsed)) {
        sendJson(res, 403, { error: "invalid-token" });
        return;
      }

      if (pathname === "/stremiox/health") {
        if (req.method !== "GET") {
          sendJson(res, 405, { error: "method-not-allowed" });
          return;
        }
        activeBackend = await backend.resolve();
        const state = getState();
        if (!isOverlayRuntimeState(state)) {
          throw new Error("Overlay runtime state failed schema validation");
        }
        sendJson(res, 200, state);
        return;
      }

      if (pathname === "/stremiox/shutdown") {
        if (req.method !== "POST") {
          sendJson(res, 405, { error: "method-not-allowed" });
          return;
        }
        sendJson(res, 200, { stopping: true });
        let scheduled = false;
        const schedule = (): void => {
          if (scheduled) return;
          scheduled = true;
          // Let the 200 response reach the client before closing the listener.
          setTimeout(() => {
            void stop();
          }, 25).unref();
        };
        if (res.writableFinished) schedule();
        else {
          res.once("finish", schedule);
          res.once("close", schedule);
        }
        return;
      }

      if (pathname === "/stremiox/rendered") {
        if (req.method !== "GET") {
          sendJson(res, 405, { error: "method-not-allowed" });
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (pathname.startsWith("/stremiox/api/")) {
        const method = req.method ?? "";
        if (method !== "GET" && method !== "POST") {
          sendJson(res, 405, { error: "method-not-allowed" });
          return;
        }
        let body: Record<string, unknown> = {};
        if (method === "POST") {
          const contentType = req.headers["content-type"] ?? "";
          if (!contentType.toLowerCase().includes("application/json")) {
            sendJson(res, 415, { error: "json-required" });
            return;
          }
          try {
            body = await readJsonBody(req);
          } catch (error) {
            sendJson(res, 400, {
              error: "invalid-body",
              message: error instanceof Error ? error.message : String(error),
            });
            return;
          }
        }
        const panel = createPanelApi({
          env: config.env,
          sourceUrl,
          uiBuild: config.uiBuild,
          showBadge: config.showBadge,
          getState,
        });
        const response = await panel.handle({
          method,
          pathname,
          query: parsed.searchParams,
          body,
        });
        if (response.contentType !== undefined) {
          sendText(
            res,
            response.status,
            response.contentType,
            response.body as Buffer,
            response.cacheControl ?? "no-store",
          );
        } else {
          sendJson(res, response.status, response.body);
        }
        return;
      }

      if (pathname === "/stremiox/inject.css" || pathname === "/stremiox/inject.js") {
        if (req.method !== "GET") {
          sendJson(res, 405, { error: "method-not-allowed" });
          return;
        }
        const customization = await loadCustomization(config.env, config.showBadge, config.token);
        if (pathname.endsWith(".css")) {
          sendText(res, 200, "text/css; charset=utf-8", customization.css, "no-store", {
            "content-security-policy": INJECTION_CSP,
          });
        } else {
          sendText(
            res,
            200,
            "application/javascript; charset=utf-8",
            customization.js,
            "no-store",
            { "content-security-policy": INJECTION_CSP },
          );
        }
        return;
      }

      sendJson(res, 404, { error: "not-found" });
      return;
    }

    if (pathname === "/") {
      if (!parsed.searchParams.has("streamingServer")) {
        record("html", req);
        parsed.searchParams.set("streamingServer", streamingServerUrl());
        res.writeHead(302, {
          location: `${parsed.pathname}${parsed.search}`,
          "cache-control": "no-store",
          ...securityHeaders(),
        });
        res.end();
        return;
      }

      record("html", req);
      const asset = classifyAsset("/", config.uiBuild);
      if (!asset) throw new Error("Could not classify the shell HTML request");
      const served = await getOrFetchAsset(sourceUrl, asset, config.env);
      const tokenQuery = config.token
        ? `?stremiox_token=${encodeURIComponent(config.token)}`
        : "";
      const patched = patchShellHtml(served.bytes.toString("utf8"), {
        uiBuild: config.uiBuild,
        streamingServer: streamingServerUrl(),
        cssUrl: `/stremiox/inject.css${tokenQuery}`,
        jsUrl: `/stremiox/inject.js${tokenQuery}`,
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
            : isPinnedAssetRequest(asset)
              ? "public, max-age=31536000, immutable"
              : "public, max-age=3600";
      sendText(res, 200, served.contentType, served.bytes, cacheControl);
      return;
    }

    record("proxy", req);
    activeBackend = await backend.resolve();
    await proxyToBackend(req, res, backend, {
      resolvedTarget: activeBackend ?? null,
      overlayPort: actualPort(),
      overlayHost: config.host,
      requestTimeoutMs: config.proxyTimeoutMs,
      responseTimeoutMs: config.proxyTimeoutMs,
    });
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
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, 500, {
          error: "overlay-error",
          message: error instanceof Error ? error.message : String(error),
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });

  async function stop(): Promise<void> {
    if (stopping) return;
    stopping = true;
    await new Promise<void>((resolve) => {
      let settled = false;
      let graceTimer: NodeJS.Timeout | undefined;
      let hardTimer: NodeJS.Timeout | undefined;
      let closeTimer: NodeJS.Timeout | undefined;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (graceTimer) clearTimeout(graceTimer);
        if (hardTimer) clearTimeout(hardTimer);
        if (closeTimer) clearTimeout(closeTimer);
        resolve();
      };
      graceTimer = setTimeout(() => {
        server.closeAllConnections?.();
        closeTimer = setTimeout(finish, 100);
        closeTimer.unref();
      }, 200);
      graceTimer.unref();
      hardTimer = setTimeout(finish, 2000);
      hardTimer.unref();
      server.close(finish);
    });
  }

  return { server, stop, getState };
}
