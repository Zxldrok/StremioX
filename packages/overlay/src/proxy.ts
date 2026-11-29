import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import type { BackendTarget } from "./backend.js";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
]);

// Explicit allowlists: no unlisted request or response header crosses the proxy.
const REQUEST_HEADER_ALLOWLIST = new Set([
  "accept",
  "accept-charset",
  "accept-encoding",
  "accept-language",
  "cache-control",
  "content-length",
  "content-range",
  "content-type",
  "if-match",
  "if-modified-since",
  "if-none-match",
  "if-range",
  "if-unmodified-since",
  "max-forwards",
  "pragma",
  "range",
  "user-agent",
  "x-requested-with",
]);

const RESPONSE_HEADER_ALLOWLIST = new Set([
  "accept-ranges",
  "cache-control",
  "content-disposition",
  "content-encoding",
  "content-language",
  "content-length",
  "content-range",
  "content-type",
  "date",
  "etag",
  "expires",
  "last-modified",
  "location",
  "retry-after",
  "server",
  "vary",
]);

// Kept explicit so that a future allowlist change cannot accidentally re-add them.
const FORBIDDEN_REQUEST_HEADERS = new Set([
  "cookie",
  "authorization",
  "origin",
  "referer",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-proto",
  "x-stremiox-token",
]);

const FORBIDDEN_RESPONSE_HEADERS = new Set(["set-cookie"]);

export const DEFAULT_PROXY_REQUEST_TIMEOUT_MS = 10000;
export const DEFAULT_PROXY_RESPONSE_TIMEOUT_MS = 20000;

export interface ProxyRequestOptions {
  /** Pass the already-resolved target so a request never resolves the backend twice. */
  resolvedTarget?: BackendTarget | null;
  /** Overlay listening port; defaults to req.socket.localPort. */
  overlayPort?: number;
  /** Overlay listening host; defaults to req.socket.localAddress. */
  overlayHost?: string;
  requestTimeoutMs?: number | undefined;
  responseTimeoutMs?: number | undefined;
}

function normalizeBindHost(value: string | undefined): string {
  const host = (value ?? "127.0.0.1").trim().toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" ? "127.0.0.1" : host;
}

function isWildcardBindHost(host: string): boolean {
  return host === "0.0.0.0" || host === "::" || host === "*";
}

function sendBadGateway(
  res: ServerResponse,
  message: string,
  error = "stremiox-backend-unavailable",
): void {
  if (res.headersSent || res.writableEnded) {
    if (!res.writableEnded) res.end();
    return;
  }
  const body = JSON.stringify({ error, message });
  res.writeHead(502, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(body);
}

function forwardableHeaders(
  headers: IncomingHttpHeaders,
  target: BackendTarget,
): Record<string, string | string[]> {
  const forwarded: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (value === undefined) continue;
    if (HOP_BY_HOP.has(lower) || FORBIDDEN_REQUEST_HEADERS.has(lower)) continue;
    if (!REQUEST_HEADER_ALLOWLIST.has(lower)) continue;
    forwarded[lower] = value;
  }
  forwarded.host = `${target.host}:${target.port}`;
  return forwarded;
}

function responseHeaders(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  const forwarded: Record<string, string | string[]> = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (value === undefined) continue;
    if (HOP_BY_HOP.has(lower) || FORBIDDEN_RESPONSE_HEADERS.has(lower)) continue;
    if (!RESPONSE_HEADER_ALLOWLIST.has(lower)) continue;
    forwarded[lower] = value;
  }
  return forwarded;
}

export async function proxyToBackend(
  req: IncomingMessage,
  res: ServerResponse,
  resolver: { resolve: () => Promise<BackendTarget | undefined> },
  options: ProxyRequestOptions = {},
): Promise<void> {
  const target =
    options.resolvedTarget !== undefined
      ? options.resolvedTarget
      : await resolver.resolve();
  if (target === null || target === undefined) {
    sendBadGateway(
      res,
      "No Stremio server was found on loopback targets 127.0.0.2:11470 or 11471-11474",
    );
    return;
  }

  const overlayPort = options.overlayPort ?? req.socket.localPort;
  const overlayHost = normalizeBindHost(options.overlayHost ?? req.socket.localAddress);
  const targetHost = normalizeBindHost(target.host);
  // Stremio legitimately serves on 127.0.0.2:11470 while the overlay listens on
  // 127.0.0.1:11470, so host AND port must match (or the bind must be wildcard)
  // before this is considered a self-loop.
  if (
    target.port === overlayPort &&
    (isWildcardBindHost(overlayHost) || targetHost === overlayHost)
  ) {
    sendBadGateway(res, "Backend target resolves to the overlay port", "stremiox-backend-self-loop");
    return;
  }

  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_PROXY_REQUEST_TIMEOUT_MS;
  const responseTimeoutMs = options.responseTimeoutMs ?? DEFAULT_PROXY_RESPONSE_TIMEOUT_MS;

  await new Promise<void>((resolvePromise) => {
    let settled = false;
    let upstream: http.ClientRequest | undefined;
    let upstreamRes: IncomingMessage | undefined;
    let requestTimer: NodeJS.Timeout | undefined;
    let responseTimer: NodeJS.Timeout | undefined;

    const clearTimers = (): void => {
      if (requestTimer) clearTimeout(requestTimer);
      if (responseTimer) clearTimeout(responseTimer);
      requestTimer = undefined;
      responseTimer = undefined;
    };

    const finish = (message?: string): void => {
      if (settled) return;
      settled = true;
      clearTimers();
      req.off("aborted", onClientAborted);
      if (message !== undefined && !res.headersSent && !res.writableEnded) {
        sendBadGateway(res, message);
      } else if (!res.writableEnded) {
        res.end();
      }
      if (upstreamRes && !upstreamRes.destroyed && !upstreamRes.complete) {
        upstreamRes.destroy();
      }
      if (upstream && !upstream.destroyed) upstream.destroy();
      resolvePromise();
    };

    const onClientAborted = (): void => finish();

    requestTimer = setTimeout(() => {
      finish("Backend request timed out");
    }, requestTimeoutMs);
    requestTimer.unref();

    try {
      upstream = http.request(
        {
          host: target.host,
          port: target.port,
          method: req.method ?? "GET",
          path: req.url ?? "/",
          headers: forwardableHeaders(req.headers, target),
        },
        (incoming) => {
          upstreamRes = incoming;
          if (requestTimer) clearTimeout(requestTimer);
          requestTimer = undefined;
          if (settled) {
            incoming.resume();
            return;
          }
          if (res.headersSent) {
            incoming.resume();
            finish();
            return;
          }

          res.writeHead(incoming.statusCode ?? 502, responseHeaders(incoming.headers));
          incoming.pipe(res);

          const armResponseTimer = (): void => {
            if (responseTimer) clearTimeout(responseTimer);
            responseTimer = setTimeout(() => {
              finish("Backend response timed out");
            }, responseTimeoutMs);
            responseTimer.unref();
          };
          armResponseTimer();
          incoming.on("data", armResponseTimer);
          incoming.once("end", () => finish());
          incoming.once("close", () => finish());
          incoming.once("error", (error: Error) => finish(error.message));
        },
      );
    } catch (error) {
      finish(error instanceof Error ? error.message : String(error));
      return;
    }

    upstream.once("error", (error: Error) => finish(error.message));
    req.once("aborted", onClientAborted);
    req.pipe(upstream);
  });
}
