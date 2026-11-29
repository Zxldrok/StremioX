import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import {
  fail,
  isFile,
  ok,
  STREMIOX_VERSION,
  type OperationResult,
} from "@stremiox/core";
import { collectDoctorReport } from "@stremiox/doctor";
import {
  disableExtension,
  enableExtension,
  isSafeExtensionId,
  listExtensions,
  uninstallExtension,
} from "@stremiox/extensions";
import {
  addDefaultSources,
  checkForUpdate,
  describeCatalogEntry,
  getCreatorInfo,
  getMarketplaceOverview,
  getMarketplaceStoragePaths,
  getPackageDirectory,
  installFromCatalog,
  listSources,
  loadInstalled,
  readAuditLog,
  refreshSources,
  removeFromCatalog,
  removeSource,
  resolveFromMarketplaceHome,
  updateFromCatalog,
} from "@stremiox/marketplace";
import {
  disableTheme,
  enableTheme,
  getThemePreview,
  isSafeThemeId,
  listThemes,
  uninstallTheme,
} from "@stremiox/themes";
import { validateSourceUrl } from "./assets.js";
import type { OverlayRuntimeState } from "./types.js";

const SAFE_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const SAFE_RELATIVE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const MAX_MEDIA_BYTES = 2 * 1024 * 1024;

export interface PanelApiOptions {
  env: NodeJS.ProcessEnv;
  sourceUrl: string;
  uiBuild: string;
  showBadge: boolean;
  getState: () => OverlayRuntimeState;
}

export interface PanelApiRequest {
  method: string;
  pathname: string;
  query: URLSearchParams;
  body: Record<string, unknown>;
}

export interface PanelApiResponse {
  status: number;
  body: unknown;
  contentType?: string;
  cacheControl?: string;
}

function json(body: unknown, status = 200): PanelApiResponse {
  return { status, body };
}

function operation<T>(result: OperationResult<T>): PanelApiResponse {
  return json(result, result.status === "ok" ? 200 : 400);
}

function invalid(message: string): PanelApiResponse {
  return operation(fail("error", message));
}

function readName(value: unknown, _label: string): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return SAFE_NAME.test(trimmed) ? trimmed : undefined;
}

function readVersion(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return /^\d+\.\d+\.\d+$/.test(value.trim()) ? value.trim() : undefined;
}

function readSource(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return readName(value, "source");
}

function isSafeRelative(value: string): boolean {
  return SAFE_RELATIVE.test(value) && !value.split("/").some((part) => part === "." || part === "..");
}

function rootForEntry(
  entry: { kind: "theme" | "extension"; id: string; version: string; source: string | null },
  env: NodeJS.ProcessEnv,
): string {
  if (entry.source !== null && isSafeRelative(entry.source)) {
    return resolveFromMarketplaceHome(entry.source, env);
  }
  return getPackageDirectory(entry.kind, entry.id, entry.version, env);
}

async function resolveInside(root: string, relative: string): Promise<string | undefined> {
  if (!isSafeRelative(relative)) return undefined;
  const target = path.resolve(root, ...relative.split("/"));
  const realRoot = await realpath(root).catch(() => path.resolve(root));
  const realTarget = await realpath(target).catch(() => undefined);
  if (realTarget !== undefined &&
      realTarget !== realRoot &&
      !realTarget.startsWith(`${realRoot}${path.sep}`)) {
    return undefined;
  }
  return target;
}

function mediaContentType(relative: string): string | undefined {
  switch (path.extname(relative).toLowerCase()) {
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".gif": return "image/gif";
    case ".webp": return "image/webp";
    default: return undefined;
  }
}

function image(bytes: Buffer, contentType: string): PanelApiResponse {
  return {
    status: 200,
    body: bytes,
    contentType,
    cacheControl: "no-store",
  };
}

async function fetchMedia(url: string, expectedHash: string): Promise<Buffer> {
  const validated = validateSourceUrl(url);
  if (!validated) throw new Error("Package media URL is not an allowed HTTPS source");
  const response = await fetch(validated, {
    headers: { "User-Agent": "stremiox-overlay" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Package media request failed with HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_MEDIA_BYTES) throw new Error("Package media exceeds the size limit");
  if (createHash("sha256").update(bytes).digest("hex") !== expectedHash) {
    throw new Error("Package media failed SHA-256 verification");
  }
  return bytes;
}

async function removePackage(
  kind: "theme" | "extension",
  id: string,
  env: NodeJS.ProcessEnv,
): Promise<PanelApiResponse> {
  const registry = await loadInstalled(env);
  const record = registry.packages.find((item) => item.id === id && item.kind === kind);
  if (record) {
    return operation(await removeFromCatalog(id, { env, confirmed: true }));
  }
  return operation(kind === "theme"
    ? await uninstallTheme(id, { env })
    : await uninstallExtension(id, { env }));
}

async function updateList(env: NodeJS.ProcessEnv): Promise<PanelApiResponse> {
  const registry = await loadInstalled(env);
  const checks = await Promise.all(registry.packages.map(async (record) => {
    const source = record.origin?.source ?? (record.source === "local" ? undefined : record.source);
    const result = await checkForUpdate(record.id, {
      env,
      ...(source === undefined ? {} : { source }),
    });
    return result.status === "ok" && result.data !== undefined
      ? result.data
      : { id: record.id, kind: record.kind, currentVersion: record.version, availableVersion: record.version, updateAvailable: false, source: record.source, digest: record.digest, error: result.message };
  }));
  return operation(ok(checks, `${checks.filter((item) => item.updateAvailable).length} update(s) available`));
}

export function createPanelApi(options: PanelApiOptions): {
  handle: (request: PanelApiRequest) => Promise<PanelApiResponse>;
} {
  const { env, getState } = options;
  const mediaCache = new Map<string, { bytes: Buffer; contentType: string }>();

  async function handleMedia(query: URLSearchParams): Promise<PanelApiResponse> {
    const id = readName(query.get("id"), "id");
    const indexRaw = query.get("index") ?? "0";
    const index = Number(indexRaw);
    if (id === undefined || !Number.isInteger(index) || index < 0 || index > 20) {
      return invalid("Invalid media request");
    }
    const source = readSource(query.get("source") ?? undefined);
    const details = await describeCatalogEntry(id, {
      env,
      shellSourceUrl: options.sourceUrl,
      ...(source === undefined ? {} : { source }),
    });
    if (details.status !== "ok" || !details.data) return operation(details);
    const entry = details.data.entry;
    const relative = entry.screenshots[index];
    if (relative === undefined) return invalid("Package has no screenshot at that index");
    const contentType = mediaContentType(relative);
    if (contentType === undefined) return invalid("Unsupported screenshot format");
    const expectedHash = entry.integrity[relative];
    if (expectedHash === undefined) return invalid("Screenshot has no pinned SHA-256 hash");

    const cacheKey = `${entry.kind}/${entry.id}@${entry.version}/${relative}`;
    const cached = mediaCache.get(cacheKey);
    if (cached) return image(cached.bytes, cached.contentType);

    const root = rootForEntry(entry, env);
    const local = await resolveInside(root, relative);
    let bytes: Buffer | undefined;
    if (local !== undefined && await isFile(local)) {
      const candidate = await readFile(local);
      if (createHash("sha256").update(candidate).digest("hex") === expectedHash) {
        bytes = candidate;
      }
    }
    if (bytes === undefined) {
      const url = entry.files?.[relative];
      if (url === undefined) return invalid("Screenshot is not available locally or from a signed source");
      try {
        bytes = await fetchMedia(url, expectedHash);
      } catch (error) {
        return invalid(error instanceof Error ? error.message : String(error));
      }
    }
    if (mediaCache.size >= 32) mediaCache.delete(mediaCache.keys().next().value ?? "");
    mediaCache.set(cacheKey, { bytes, contentType });
    return image(bytes, contentType);
  }

  async function handle(request: PanelApiRequest): Promise<PanelApiResponse> {
    const { method, pathname, query, body } = request;
    const post = method === "POST";
    const get = method === "GET";

    if (get && pathname === "/stremiox/api/state") {
      const [overview, themes, extensions] = await Promise.all([
        getMarketplaceOverview({ env }),
        listThemes(env),
        listExtensions(env),
      ]);
      if (overview.status !== "ok" || !overview.data) return operation(overview);
      const state = getState();
      return operation(ok({
        version: STREMIOX_VERSION,
        overlay: {
          status: state.status,
          port: state.port,
          sourceUrl: state.sourceUrl,
          uiBuild: state.uiBuild,
          activeBackendPort: state.activeBackendPort,
        },
        counts: overview.data.counts,
        activeThemes: themes.filter((theme) => theme.enabled).map((theme) => theme.id),
        enabledExtensions: extensions.filter((extension) => extension.enabled).map((extension) => extension.id),
      }, "StremioX state ready"));
    }

    if (get && pathname === "/stremiox/api/marketplace") {
      return operation(await getMarketplaceOverview({ env }));
    }
    if (get && pathname === "/stremiox/api/marketplace/details") {
      const id = readName(query.get("id"), "id");
      if (id === undefined) return invalid("Invalid package id");
      const source = readSource(query.get("source") ?? undefined);
      return operation(await describeCatalogEntry(id, {
        env,
        shellSourceUrl: options.sourceUrl,
        ...(source === undefined ? {} : { source }),
      }));
    }
    if (get && pathname === "/stremiox/api/marketplace/media") {
      return handleMedia(query);
    }
    if (get && pathname === "/stremiox/api/marketplace/creator") {
      return operation(ok(getCreatorInfo(), "Creator requirements loaded"));
    }

    if (post && (pathname === "/stremiox/api/marketplace/install" ||
                 pathname === "/stremiox/api/marketplace/update")) {
      const id = readName(body.id, "id");
      if (id === undefined) return invalid("Invalid package id");
      const source = readSource(body.source);
      const version = readVersion(body.version);
      const apiOptions = {
        env,
        confirmed: true,
        shellSourceUrl: options.sourceUrl,
        ...(source === undefined ? {} : { source }),
        ...(version === undefined ? {} : { version }),
      };
      const result: OperationResult<unknown> = pathname.endsWith("/install")
        ? await installFromCatalog(id, apiOptions)
        : await updateFromCatalog(id, apiOptions);
      return operation(result);
    }
    if (post && pathname === "/stremiox/api/marketplace/remove") {
      const id = readName(body.id, "id");
      if (id === undefined) return invalid("Invalid package id");
      const source = readSource(body.source);
      return operation(await removeFromCatalog(id, {
        env,
        confirmed: true,
        ...(source === undefined ? {} : { source }),
      }));
    }

    if (get && pathname === "/stremiox/api/themes") {
      return operation(ok(await listThemes(env), "Themes loaded"));
    }
    if (get && pathname === "/stremiox/api/themes/preview") {
      const id = readName(query.get("id"), "id");
      if (id === undefined || !isSafeThemeId(id)) return invalid("Invalid theme id");
      return operation(await getThemePreview(id, env));
    }
    if (post && pathname === "/stremiox/api/themes/enable") {
      const id = readName(body.id, "id");
      if (id === undefined || !isSafeThemeId(id)) return invalid("Invalid theme id");
      return operation(await enableTheme(id, { env }));
    }
    if (post && pathname === "/stremiox/api/themes/disable") {
      const id = readName(body.id, "id");
      if (id === undefined || !isSafeThemeId(id)) return invalid("Invalid theme id");
      return operation(await disableTheme(id, { env }));
    }
    if (post && pathname === "/stremiox/api/themes/remove") {
      const id = readName(body.id, "id");
      if (id === undefined || !isSafeThemeId(id)) return invalid("Invalid theme id");
      return removePackage("theme", id, env);
    }

    if (get && pathname === "/stremiox/api/extensions") {
      return operation(ok(await listExtensions(env), "Extensions loaded"));
    }
    if (post && pathname === "/stremiox/api/extensions/enable") {
      const id = readName(body.id, "id");
      if (id === undefined || !isSafeExtensionId(id)) return invalid("Invalid extension id");
      return operation(await enableExtension(id, { env }));
    }
    if (post && pathname === "/stremiox/api/extensions/disable") {
      const id = readName(body.id, "id");
      if (id === undefined || !isSafeExtensionId(id)) return invalid("Invalid extension id");
      return operation(await disableExtension(id, { env }));
    }
    if (post && pathname === "/stremiox/api/extensions/remove") {
      const id = readName(body.id, "id");
      if (id === undefined || !isSafeExtensionId(id)) return invalid("Invalid extension id");
      return removePackage("extension", id, env);
    }

    if (get && pathname === "/stremiox/api/updates") {
      return updateList(env);
    }

    if (get && pathname === "/stremiox/api/doctor") {
      // The panel runs diagnostics locally; it never downloads a release or
      // exposes the loopback token in the report.
      const state = getState();
      const report = await collectDoctorReport({
        env,
        offline: true,
        overlay: {
          status: "running",
          host: state.host,
          port: state.port,
          activeBackendPort: state.activeBackendPort,
          source: "live",
        },
      });
      return operation(ok(report, `Diagnostics completed with ${report.status}`));
    }

    if (get && pathname === "/stremiox/api/settings") {
      const [sources, registry, audit] = await Promise.all([
        listSources(env),
        loadInstalled(env),
        readAuditLog({ env, limit: 20 }),
      ]);
      const state = getState();
      return operation(ok({
        sources: sources.status === "ok" ? sources.data : [],
        storage: getMarketplaceStoragePaths(env),
        context: registry.context,
        overlay: {
          host: state.host,
          port: state.port,
          sourceUrl: state.sourceUrl,
          uiBuild: state.uiBuild,
          backendPort: state.backendPort,
          activeBackendPort: state.activeBackendPort,
          showBadge: options.showBadge,
        },
        audit: audit.status === "ok" ? audit.data : [],
      }, "Settings loaded"));
    }
    if (post && pathname === "/stremiox/api/settings/sources/refresh") {
      return operation(await refreshSources(env));
    }
    if (post && pathname === "/stremiox/api/settings/sources/add-default") {
      return operation(await addDefaultSources({ env, confirmed: true }));
    }
    if (post && pathname === "/stremiox/api/settings/sources/remove") {
      const name = readName(body.name, "name");
      if (name === undefined) return invalid("Invalid source name");
      if (body.confirmed !== true) {
        return operation(fail("cancelled", "Source removal requires explicit confirmation"));
      }
      return operation(await removeSource(name, { env, confirmed: true }));
    }

    if (get && pathname === "/stremiox/api/about") {
      const state = getState();
      return operation(ok({
        version: STREMIOX_VERSION,
        repository: "https://github.com/Zxldrok/StremioX",
        overlay: {
          sourceUrl: state.sourceUrl,
          uiBuild: state.uiBuild,
          startedAt: state.startedAt,
          pid: state.pid,
        },
        status: "Loopback-only overlay with signed marketplace verification",
      }, "About StremioX"));
    }

    return json(fail("error", `Unknown StremioX API route: ${pathname}`), 404);
  }

  return { handle };
}
