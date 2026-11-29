import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  ensureDirectory,
  hashFile,
  isFile,
  readJsonFile,
} from "@stremiox/core";
import { getOverlayCacheDirectory } from "./paths.js";
import type { AssetKind, AssetRequest, CachedAssetRecord } from "./types.js";

export interface ServedAsset {
  bytes: Buffer;
  contentType: string;
  sha256: string;
  fromCache: boolean;
  stale: boolean;
}

export interface ValidateSourceUrlOptions {
  /** Only for local tests; production sources must be HTTPS. */
  allowHttp?: boolean;
}

const DEFAULT_MAX_ASSET_BYTES = 32 * 1024 * 1024;
const DEFAULT_CACHE_QUOTA_BYTES = 128 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30000;
const inFlight = new Map<string, Promise<ServedAsset>>();

export function validateSourceUrl(
  value: string,
  options: ValidateSourceUrlOptions = {},
): string | undefined {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && !(options.allowHttp === true && parsed.protocol === "http:")) {
      return undefined;
    }
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function classifyAsset(urlValue: string, uiBuild: string): AssetRequest | undefined {
  let url: URL;
  try {
    url = new URL(urlValue, "http://overlay.local");
  } catch {
    return undefined;
  }

  const pathname = url.pathname;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  if (decoded.includes("..") || decoded.includes("\\")) return undefined;

  let kind: AssetKind;
  let sourcePath = pathname;
  if (pathname === "/") {
    kind = "html";
    sourcePath = "/";
  } else if (pathname === `/blob.css` && url.searchParams.get("ver") === uiBuild) {
    kind = "style";
  } else if (pathname === `/blob.js` && url.searchParams.get("ver") === uiBuild) {
    kind = "script";
  } else if (decoded.startsWith("/images/")) {
    kind = "image";
  } else if (pathname === "/favicon.ico") {
    kind = "icon";
  } else {
    return undefined;
  }

  const sourceSearch = kind === "html" ? "" : url.search;
  return {
    sourcePath,
    sourceSearch,
    kind,
    cacheKey: hashBytes(Buffer.from(`${sourcePath}${sourceSearch}`, "utf8")),
  };
}

/** Immutable caching is only safe when the asset URL carries a pinned build hash. */
export function isPinnedAssetRequest(request: AssetRequest): boolean {
  if (request.kind !== "script" && request.kind !== "style") return false;
  const params = new URLSearchParams(request.sourceSearch.replace(/^\?/, ""));
  const version = params.get("ver") ?? "";
  return /^[a-f0-9]{6,64}$/i.test(version);
}

function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function envByteLimit(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function maxAssetBytes(env: NodeJS.ProcessEnv): number {
  return envByteLimit(env, "STREMIOX_OVERLAY_ASSET_MAX_BYTES", DEFAULT_MAX_ASSET_BYTES);
}

function cacheQuotaBytes(env: NodeJS.ProcessEnv): number {
  return envByteLimit(env, "STREMIOX_OVERLAY_CACHE_MAX_BYTES", DEFAULT_CACHE_QUOTA_BYTES);
}

function contentTypeFor(kind: AssetKind, upstream: string | null): string {
  if (kind === "script") return "application/javascript; charset=utf-8";
  if (kind === "style") return "text/css; charset=utf-8";
  if (kind === "html") return "text/html; charset=utf-8";
  if (upstream && upstream.length > 0) return upstream;
  if (kind === "icon") return "image/x-icon";
  return "application/octet-stream";
}

async function atomicWriteCacheFile(
  target: string,
  contents: string | Uint8Array,
): Promise<void> {
  await ensureDirectory(path.dirname(target));
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents);
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function validRecord(record: CachedAssetRecord): boolean {
  return (
    typeof record.sourceUrl === "string" &&
    typeof record.contentType === "string" &&
    /^[a-f0-9]{64}$/i.test(record.sha256) &&
    typeof record.fetchedAt === "string" &&
    Number.isInteger(record.bytes) &&
    record.bytes >= 0
  );
}

async function readCached(
  cacheKey: string,
  env: NodeJS.ProcessEnv,
): Promise<{ bytes: Buffer; record: CachedAssetRecord } | undefined> {
  const cacheDirectory = getOverlayCacheDirectory(env);
  const dataPath = path.join(cacheDirectory, `${cacheKey}.bin`);
  const recordPath = path.join(cacheDirectory, `${cacheKey}.json`);
  if (!(await isFile(dataPath)) || !(await isFile(recordPath))) return undefined;
  try {
    const [bytes, record] = await Promise.all([
      readFile(dataPath),
      readJsonFile<CachedAssetRecord>(recordPath),
    ]);
    if (!validRecord(record)) return undefined;
    if (bytes.length > maxAssetBytes(env)) return undefined;
    if (!(await verifyCachedAsset(cacheKey, env))) return undefined;
    if (hashBytes(bytes) !== record.sha256) return undefined;
    return { bytes, record };
  } catch {
    return undefined;
  }
}

async function readLimitedBody(
  response: Awaited<ReturnType<typeof fetch>>,
  limit: number,
): Promise<Buffer> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    const size = Number(declared);
    if (Number.isFinite(size) && size > limit) {
      throw new Error(`Asset exceeds the ${limit}-byte size limit`);
    }
  }
  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > limit) {
        await reader.cancel();
        throw new Error(`Asset exceeds the ${limit}-byte size limit`);
      }
      chunks.push(chunk);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The stream may already be cancelled; nothing else to release.
    }
  }
  return Buffer.concat(chunks, total);
}

async function enforceCacheQuota(cacheDirectory: string, env: NodeJS.ProcessEnv): Promise<void> {
  const quota = cacheQuotaBytes(env);
  let entries: string[];
  try {
    entries = await readdir(cacheDirectory);
  } catch {
    return;
  }

  const candidates: Array<{
    bytes: number;
    fetchedAt: number;
    dataPath: string;
    recordPath: string;
  }> = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const cacheKey = entry.slice(0, -".json".length);
    const dataPath = path.join(cacheDirectory, `${cacheKey}.bin`);
    const recordPath = path.join(cacheDirectory, entry);
    try {
      const record = await readJsonFile<CachedAssetRecord>(recordPath);
      if (!validRecord(record) || !(await isFile(dataPath))) continue;
      const { size } = await stat(dataPath);
      candidates.push({
        bytes: size,
        fetchedAt: Date.parse(record.fetchedAt) || 0,
        dataPath,
        recordPath,
      });
    } catch {
      continue;
    }
  }

  candidates.sort((left, right) => left.fetchedAt - right.fetchedAt);
  let total = candidates.reduce((sum, entry) => sum + entry.bytes, 0);
  for (const entry of candidates) {
    if (total <= quota) break;
    await Promise.all([
      rm(entry.dataPath, { force: true }),
      rm(entry.recordPath, { force: true }),
    ]);
    total -= entry.bytes;
  }
}

async function fetchAndCacheAsset(
  sourceUrl: string,
  request: AssetRequest,
  env: NodeJS.ProcessEnv,
): Promise<ServedAsset> {
  const cacheDirectory = getOverlayCacheDirectory(env);
  const dataPath = path.join(cacheDirectory, `${request.cacheKey}.bin`);
  const recordPath = path.join(cacheDirectory, `${request.cacheKey}.json`);
  const cached = await readCached(request.cacheKey, env);

  const source = new URL(sourceUrl);
  const basePath = source.pathname.endsWith("/") ? source.pathname : `${source.pathname}/`;
  const relativePath = request.sourcePath === "/" ? "" : request.sourcePath.replace(/^\/+/, "");
  source.pathname = `${basePath}${relativePath}`;
  source.search = request.sourceSearch;

  try {
    const response = await fetch(source, {
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { "user-agent": "StremioX/0.1 overlay" },
    });
    if (!response.ok) {
      throw new Error(`Upstream returned HTTP ${response.status}`);
    }
    const bytes = await readLimitedBody(response, maxAssetBytes(env));
    const sha256 = hashBytes(bytes);
    const record: CachedAssetRecord = {
      sourceUrl: source.toString(),
      contentType: contentTypeFor(request.kind, response.headers.get("content-type")),
      sha256,
      fetchedAt: new Date().toISOString(),
      bytes: bytes.length,
    };
    await Promise.all([
      atomicWriteCacheFile(dataPath, bytes),
      atomicWriteCacheFile(recordPath, `${JSON.stringify(record, null, 2)}\n`),
    ]);
    await enforceCacheQuota(cacheDirectory, env);
    return {
      bytes,
      contentType: record.contentType,
      sha256,
      fromCache: false,
      stale: false,
    };
  } catch (error) {
    if (cached) {
      return {
        bytes: cached.bytes,
        contentType: contentTypeFor(request.kind, cached.record.contentType),
        sha256: cached.record.sha256,
        fromCache: true,
        stale: true,
      };
    }
    throw error;
  }
}

export async function getOrFetchAsset(
  sourceUrl: string,
  request: AssetRequest,
  env: NodeJS.ProcessEnv,
): Promise<ServedAsset> {
  const key = `${getOverlayCacheDirectory(env)}|${sourceUrl}|${request.cacheKey}`;
  const pending = inFlight.get(key);
  if (pending !== undefined) return pending;

  const operation = fetchAndCacheAsset(sourceUrl, request, env);
  inFlight.set(key, operation);
  try {
    return await operation;
  } finally {
    inFlight.delete(key);
  }
}

export async function verifyCachedAsset(
  cacheKey: string,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  const cacheDirectory = getOverlayCacheDirectory(env);
  const dataPath = path.join(cacheDirectory, `${cacheKey}.bin`);
  const recordPath = path.join(cacheDirectory, `${cacheKey}.json`);
  if (!(await isFile(dataPath)) || !(await isFile(recordPath))) return false;
  try {
    const record = await readJsonFile<CachedAssetRecord>(recordPath);
    if (!validRecord(record)) return false;
    const actual = await hashFile(dataPath);
    return actual === record.sha256;
  } catch {
    return false;
  }
}
