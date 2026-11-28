import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { BackendResolver } from "./backend.js";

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

function sendBadGateway(res: ServerResponse, message: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = JSON.stringify({ error: "stremiox-backend-unavailable", message });
  res.writeHead(502, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

export async function proxyToBackend(
  req: IncomingMessage,
  res: ServerResponse,
  resolver: BackendResolver,
): Promise<void> {
  const target = await resolver.resolve();
  if (target === undefined) {
    sendBadGateway(
      res,
      "No Stremio server was found on loopback targets 127.0.0.2:11470 or 11471-11474",
    );
    return;
  }

  const headers: Record<string, string | string[] | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (HOP_BY_HOP.has(name.toLowerCase()) || value === undefined) continue;
    headers[name] = value;
  }
  headers.host = `${target.host}:${target.port}`;

  await new Promise<void>((resolve) => {
    const upstream = http.request(
      {
        host: target.host,
        port: target.port,
        method: req.method ?? "GET",
        path: req.url ?? "/",
        headers,
      },
      (upstreamRes) => {
        if (res.headersSent) {
          upstreamRes.resume();
          resolve();
          return;
        }
        const responseHeaders: Record<string, string | string[] | undefined> = {};
        for (const [name, value] of Object.entries(upstreamRes.headers)) {
          if (HOP_BY_HOP.has(name.toLowerCase()) || value === undefined) continue;
          responseHeaders[name] = value;
        }
        res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);
        upstreamRes.pipe(res);
        upstreamRes.once("end", () => resolve());
        upstreamRes.once("error", () => resolve());
      },
    );

    upstream.once("error", (error) => {
      sendBadGateway(res, error instanceof Error ? error.message : String(error));
      resolve();
    });
    req.once("aborted", () => upstream.destroy());
    req.pipe(upstream);
  });
}
