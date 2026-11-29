import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseVersion, versionToString } from "@stremiox/core";

/** The shell channel configured by Stremio Desktop when no --webui-url is supplied. */
export const DEFAULT_SHELL_SOURCE_URL = "https://app.strem.io/shell-v4.4/";

const MAX_SHELL_ASSET_BYTES = 32 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 5 * 60 * 1000;

export interface ShellFetchResponse {
  status: number;
  body: Uint8Array | string;
}

/** Injectable asset reader. Production uses global fetch; tests use deterministic fixtures. */
export type ShellFetcher = (url: string) => Promise<ShellFetchResponse>;

export interface DetectShellRuntimeOptions {
  /** Exact shell channel, for example the URL from overlay state or Stremio server.js. */
  sourceUrl?: string;
  env?: NodeJS.ProcessEnv;
  fetcher?: ShellFetcher;
  timeoutMs?: number;
  /** Only for loopback test servers; production sources must use HTTPS. */
  allowHttp?: boolean;
}

export interface ShellRuntimeResult {
  status: "detected" | "override" | "unknown";
  message: string;
  /** Semantic version embedded in the shell bundle; never the Desktop executable version. */
  shellVersion: string | null;
  /** Short asset build identifier from the shell HTML query string. */
  uiBuild: string | null;
  sourceUrl: string;
  evidence: {
    htmlSha256: string | null;
    bundleSha256: string | null;
  };
  warnings: string[];
}

interface CachedDetection {
  at: number;
  result: ShellRuntimeResult;
}

const cache = new Map<string, CachedDetection>();
const inFlight = new Map<string, Promise<ShellRuntimeResult>>();

export function validateShellSourceUrl(
  value: string | undefined | null,
  options: Pick<DetectShellRuntimeOptions, "allowHttp"> = {},
): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.username || url.password) return undefined;
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "http:") {
      const loopback = url.hostname === "127.0.0.1" ||
        url.hostname === "::1" ||
        url.hostname.toLowerCase() === "localhost";
      if (options.allowHttp === true || loopback) return url.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function resolveShellSourceUrl(
  options: DetectShellRuntimeOptions = {},
): string {
  const explicit = validateShellSourceUrl(options.sourceUrl, options);
  if (explicit) return explicit;

  const env = options.env ?? process.env;
  const fromOverlay = validateShellSourceUrl(env.STREMIOX_OVERLAY_SOURCE, options);
  if (fromOverlay) return fromOverlay;

  return DEFAULT_SHELL_SOURCE_URL;
}

/** Extracts the short build identifier used by the shell HTML for blob.js/blob.css. */
export function parseShellBuildFromHtml(html: string): string | null {
  for (const pattern of [
    /blob\.js\?ver=([A-Za-z0-9][A-Za-z0-9._-]{0,63})/i,
    /blob\.css\?ver=([A-Za-z0-9][A-Za-z0-9._-]{0,63})/i,
  ]) {
    const match = pattern.exec(html);
    if (match?.[1]) return match[1];
  }
  return null;
}

/**
 * Reads the semantic version of the web shell from its bundled `./package` module.
 * The Desktop executable version and the `ver=` build id are deliberately not used.
 */
export function parseShellVersionFromBundle(source: string): string | null {
  const match = /[A-Za-z_$][\w$]*\.exports\s*=\s*\{\s*displayName\s*:\s*"Stremio"\s*,\s*name\s*:\s*"stremio"\s*,\s*version\s*:\s*"(\d+\.\d+\.\d+)"/.exec(
    source,
  );
  const raw = match?.[1];
  if (!raw) return null;
  const parsed = parseVersion(raw);
  return parsed ? versionToString(parsed) : null;
}

/** Reads the configured shell channel from Stremio Desktop's server.js. */
export function parseShellSourceUrlFromServer(source: string): string | null {
  const match = /webUILocation\s*=\s*argv\["webui-location"\]\s*\|\|\s*process\.env\.WEBUI_LOCATION\s*\|\|\s*"([^"]+)"/.exec(
    source,
  );
  const candidate = match?.[1];
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function readShellSourceUrlFromServer(
  serverPath: string,
): Promise<string | null> {
  try {
    return parseShellSourceUrlFromServer(await readFile(serverPath, "utf8"));
  } catch {
    return null;
  }
}

function digest(body: Uint8Array | string): string {
  const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body);
  return createHash("sha256").update(bytes).digest("hex");
}

function asText(body: Uint8Array | string): string {
  return typeof body === "string" ? body : Buffer.from(body).toString("utf8");
}

async function defaultFetcher(
  url: string,
  timeoutMs: number,
): Promise<ShellFetchResponse> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_SHELL_ASSET_BYTES) {
    throw new Error(`Shell asset exceeds ${MAX_SHELL_ASSET_BYTES} bytes`);
  }
  return { status: response.status, body: bytes };
}

async function fetchText(
  url: string,
  fetcher: ShellFetcher,
): Promise<{ text: string; sha256: string }> {
  const response = await fetcher(url);
  if (response.status !== 200) throw new Error(`Shell asset request failed: ${response.status}`);
  const text = asText(response.body);
  if (Buffer.byteLength(text, "utf8") > MAX_SHELL_ASSET_BYTES) {
    throw new Error("Shell asset exceeds the allowed size");
  }
  return { text, sha256: digest(response.body) };
}

function unknown(
  sourceUrl: string,
  message: string,
  warnings: string[],
  evidence: ShellRuntimeResult["evidence"] = { htmlSha256: null, bundleSha256: null },
  uiBuild: string | null = null,
): ShellRuntimeResult {
  return {
    status: "unknown",
    message,
    shellVersion: null,
    uiBuild,
    sourceUrl,
    evidence,
    warnings,
  };
}

async function detectUncached(options: DetectShellRuntimeOptions): Promise<ShellRuntimeResult> {
  const sourceUrl = resolveShellSourceUrl(options);
  const warnings: string[] = [];
  const fetcher: ShellFetcher = options.fetcher
    ? options.fetcher
    : (url) => defaultFetcher(url, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let html: { text: string; sha256: string };
  try {
    html = await fetchText(sourceUrl, fetcher);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return unknown(sourceUrl, `Stremio shell HTML could not be read: ${reason}`, [reason]);
  }

  const uiBuild = parseShellBuildFromHtml(html.text);
  if (!uiBuild) {
    return unknown(
      sourceUrl,
      "Stremio shell build identifier could not be found in the served HTML",
      warnings,
      { htmlSha256: html.sha256, bundleSha256: null },
    );
  }

  let bundle: { text: string; sha256: string };
  try {
    const bundleUrl = new URL(`blob.js?ver=${encodeURIComponent(uiBuild)}`, sourceUrl).toString();
    bundle = await fetchText(bundleUrl, fetcher);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return unknown(
      sourceUrl,
      `Stremio shell bundle could not be read: ${reason}`,
      [...warnings, reason],
      { htmlSha256: html.sha256, bundleSha256: null },
      uiBuild,
    );
  }

  const shellVersion = parseShellVersionFromBundle(bundle.text);
  const evidence = { htmlSha256: html.sha256, bundleSha256: bundle.sha256 };
  if (!shellVersion) {
    return unknown(
      sourceUrl,
      "Stremio shell version could not be parsed from the served bundle",
      warnings,
      evidence,
      uiBuild,
    );
  }

  return {
    status: "detected",
    message: `Stremio shell ${shellVersion} detected from ${sourceUrl} (build ${uiBuild})`,
    shellVersion,
    uiBuild,
    sourceUrl,
    evidence,
    warnings,
  };
}

/**
 * Single source of truth for the web shell version used by the CLI, overlay and
 * marketplace. Results from the default network fetcher are cached briefly; an
 * injected fetcher always runs so tests and callers stay deterministic.
 */
export async function detectShellRuntime(
  options: DetectShellRuntimeOptions = {},
): Promise<ShellRuntimeResult> {
  const sourceUrl = resolveShellSourceUrl(options);
  if (options.fetcher) return detectUncached({ ...options, sourceUrl });

  const cached = cache.get(sourceUrl);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.result;
  const running = inFlight.get(sourceUrl);
  if (running) return running;

  const task = detectUncached({ ...options, sourceUrl });
  inFlight.set(sourceUrl, task);
  try {
    const result = await task;
    if (result.status === "detected") cache.set(sourceUrl, { at: Date.now(), result });
    return result;
  } finally {
    inFlight.delete(sourceUrl);
  }
}
