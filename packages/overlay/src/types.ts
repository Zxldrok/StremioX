import type { Server } from "node:http";

export const DEFAULT_OVERLAY_PORT = 11470;
export const DEFAULT_BACKEND_PORT = 11471;
export const DEFAULT_UI_BUILD = "d81e11";
export const DEFAULT_SOURCE_URL = "https://app.strem.io/shell-v4.4/";

export type AssetKind = "html" | "script" | "style" | "image" | "icon";

export interface AssetRequest {
  sourcePath: string;
  sourceSearch: string;
  kind: AssetKind;
  cacheKey: string;
}

export interface CachedAssetRecord {
  sourceUrl: string;
  contentType: string;
  sha256: string;
  fetchedAt: string;
  bytes: number;
}

export interface OverlayConfig {
  host: string;
  port: number;
  sourceUrl: string;
  uiBuild: string;
  backendPort: number | null;
  env: NodeJS.ProcessEnv;
  token?: string;
  showBadge: boolean;
  /** Opt-in for a local plain-HTTP asset source; HTTPS is required by default. */
  allowHttpSource?: boolean;
  /** Opt-in for binding a non-loopback interface; loopback is required by default. */
  allowNonLoopbackHost?: boolean;
  proxyTimeoutMs?: number;
}

export interface OverlayRequestLog {
  at: string;
  method: string;
  url: string;
  kind: "control" | "html" | "asset" | "injection" | "proxy" | "error";
}

export interface OverlayRuntimeState {
  status: "running";
  host: string;
  port: number;
  sourceUrl: string;
  uiBuild: string;
  backendPort: number | null;
  activeBackendPort: number | null;
  activeBackendHost: string | null;
  startedAt: string;
  pid: number;
  requestCount: number;
  lastRequests: OverlayRequestLog[];
}

export function isOverlayRuntimeState(value: unknown): value is OverlayRuntimeState {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<OverlayRuntimeState>;
  return (
    candidate.status === "running" &&
    typeof candidate.host === "string" &&
    Number.isInteger(candidate.port) &&
    typeof candidate.sourceUrl === "string" &&
    typeof candidate.uiBuild === "string" &&
    (candidate.backendPort === null || Number.isInteger(candidate.backendPort)) &&
    (candidate.activeBackendPort === null || Number.isInteger(candidate.activeBackendPort)) &&
    (candidate.activeBackendHost === null || typeof candidate.activeBackendHost === "string") &&
    typeof candidate.startedAt === "string" &&
    Number.isInteger(candidate.pid) &&
    typeof candidate.requestCount === "number" &&
    Array.isArray(candidate.lastRequests)
  );
}

export interface OverlayStateFile {
  version: 1;
  port: number;
  token: string;
  startedAt: string;
  pid: number;
  sourceUrl: string;
  uiBuild: string;
  backendPort: number | null;
}

export interface OverlayHandle {
  server: Server;
  stop: () => Promise<void>;
  getState: () => OverlayRuntimeState;
}
