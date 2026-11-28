import { createHash } from "node:crypto";
import path from "node:path";
import {
  atomicWriteFile,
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

export function validateSourceUrl(value: string): string | undefined {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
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

function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function contentTypeFor(kind: AssetKind, upstream: string | null): string {
  if (kind === "script") return "application/javascript; charset=utf-8";
  if (kind === "style") return "text/css; charset=utf-8";
  if (kind === "html") return "text/html; charset=utf-8";
  if (upstream && upstream.length > 0) return upstream;
  if (kind === "icon") return "image/x-icon";
  return "application/octet-stream";
}

async function readCached(
  dataPath: string,
  recordPath: string,
): Promise<{ bytes: Buffer; record: CachedAssetRecord } | undefined> {
  if (!(await isFile(dataPath)) || !(await isFile(recordPath))) return undefined;
  try {
    const [bytes, record] = await Promise.all([
      import("node:fs/promises").then((fs) => fs.readFile(dataPath)),
      readJsonFile<CachedAssetRecord>(recordPath),
    ]);
    const actual = hashBytes(bytes);
    if (actual !== record.sha256) return undefined;
    return { bytes, record };
  } catch {
    return undefined;
  }
}

export async function getOrFetchAsset(
  sourceUrl: string,
  request: AssetRequest,
  env: NodeJS.ProcessEnv,
): Promise<ServedAsset> {
  const cacheDirectory = getOverlayCacheDirectory(env);
  const dataPath = path.join(cacheDirectory, `${request.cacheKey}.bin`);
  const recordPath = path.join(cacheDirectory, `${request.cacheKey}.json`);
  const cached = await readCached(dataPath, recordPath);

  const source = new URL(sourceUrl);
  const basePath = source.pathname.endsWith("/") ? source.pathname : `${source.pathname}/`;
  const relativePath = request.sourcePath === "/" ? "" : request.sourcePath.replace(/^\/+/, "");
  source.pathname = `${basePath}${relativePath}`;
  source.search = request.sourceSearch;

  try {
    const response = await fetch(source, {
      signal: AbortSignal.timeout(30000),
      headers: { "user-agent": "StremioX/0.1 overlay" },
    });
    if (!response.ok) {
      throw new Error(`Upstream returned HTTP ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const sha256 = hashBytes(bytes);
    const record: CachedAssetRecord = {
      sourceUrl: source.toString(),
      contentType: contentTypeFor(request.kind, response.headers.get("content-type")),
      sha256,
      fetchedAt: new Date().toISOString(),
      bytes: bytes.length,
    };
    await Promise.all([
      atomicWriteFile(dataPath, bytes),
      atomicWriteFile(recordPath, `${JSON.stringify(record, null, 2)}\n`),
    ]);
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
    const actual = await hashFile(dataPath);
    return actual === record.sha256;
  } catch {
    return false;
  }
}
