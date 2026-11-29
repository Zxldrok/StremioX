import http from "node:http";
import net from "node:net";

const CANDIDATE_PORTS = [11471, 11472, 11473, 11474] as const;
const ALIAS_HOST = "127.0.0.2";
const DEFAULT_CACHE_MS = 1000;

export interface BackendTarget {
  host: string;
  port: number;
}

export interface BackendResolverOptions {
  cacheMs?: number;
}

export function isValidBackendPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

async function canConnect(target: BackendTarget, timeoutMs = 300): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host: target.host, port: target.port });
    let settled = false;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function looksLikeStremioServer(target: BackendTarget): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const request = http.request(
      {
        host: target.host,
        port: target.port,
        method: "GET",
        path: "/",
        headers: { host: `${target.host}:${target.port}` },
        timeout: 800,
      },
      (response) => {
        response.resume();
        const location = response.headers.location ?? "";
        finish(
          (response.statusCode === 302 || response.statusCode === 307) &&
            location.includes("streamingServer="),
        );
      },
    );
    request.once("timeout", () => {
      request.destroy();
      finish(false);
    });
    request.once("error", () => finish(false));
    request.end();
  });
}

function autoCandidates(): BackendTarget[] {
  const targets: BackendTarget[] = [
    // Stremio binds 0.0.0.0:11470 while the overlay owns 127.0.0.1:11470.
    // A second loopback address reaches the Stremio listener without leaving the host.
    { host: ALIAS_HOST, port: 11470 },
  ];
  for (const port of CANDIDATE_PORTS) {
    targets.push({ host: "127.0.0.1", port });
    targets.push({ host: ALIAS_HOST, port });
  }
  return targets;
}

export interface BackendResolver {
  resolve: () => Promise<BackendTarget | undefined>;
}

export function createBackendResolver(
  configuredPort: number | null,
  options: BackendResolverOptions = {},
): BackendResolver {
  const cacheMs = options.cacheMs ?? DEFAULT_CACHE_MS;
  let cached:
    | { target: BackendTarget | undefined; at: number }
    | undefined;
  let pending: Promise<BackendTarget | undefined> | undefined;

  async function detect(): Promise<BackendTarget | undefined> {
    if (configuredPort !== null) {
      if (!isValidBackendPort(configuredPort)) return undefined;
      const target: BackendTarget = { host: "127.0.0.1", port: configuredPort };
      if (!(await canConnect(target))) return undefined;
      // Explicitly configured ports must still prove they are the Stremio server.
      if (!(await looksLikeStremioServer(target))) return undefined;
      return target;
    }

    for (const target of autoCandidates()) {
      if (!(await canConnect(target))) continue;
      if (!(await looksLikeStremioServer(target))) continue;
      return target;
    }
    return undefined;
  }

  return {
    resolve(): Promise<BackendTarget | undefined> {
      const now = Date.now();
      if (cached !== undefined && now - cached.at < cacheMs) {
        return Promise.resolve(cached.target);
      }
      if (pending !== undefined) return pending;

      pending = detect()
        .then((target) => {
          cached = { target, at: Date.now() };
          return target;
        })
        .finally(() => {
          pending = undefined;
        });
      return pending;
    },
  };
}
