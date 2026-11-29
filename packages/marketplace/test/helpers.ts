import { atomicWriteJson, hashText } from "@stremiox/core";
import type { ShellFetcher } from "@stremiox/detector";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getCatalogPath,
  getMarketplaceHome,
  getPackageDirectory,
} from "../src/index.js";
import type {
  InstalledRegistry,
  LocalCatalog,
  MarketplaceEntry,
  MarketplaceKind,
} from "../src/index.js";

export async function makeRoot(prefix: string): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), prefix));
}

export function envFor(root: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    APPDATA: path.join(root, "appdata"),
    LOCALAPPDATA: path.join(root, "localappdata"),
  };
}

export async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
}

export interface FixtureOptions {
  kind?: MarketplaceKind;
  version?: string;
  requires?: string[];
  dependencies?: MarketplaceEntry["dependencies"];
  shellRange?: string;
  uiBuild?: string | null;
  screenshot?: boolean;
  tamper?: boolean;
  largeCss?: boolean;
  source?: string | null;
  localDirectory?: string | null;
}

export async function writeFixture(
  root: string,
  env: NodeJS.ProcessEnv,
  id: string,
  options: FixtureOptions = {},
): Promise<MarketplaceEntry> {
  const kind = options.kind ?? "theme";
  const version = options.version ?? "1.0.0";
  const shellRange = options.shellRange ?? ">=4.4.0 <=4.5.0";
  const uiBuild = options.uiBuild === undefined ? "test-build" : options.uiBuild;
  const dir = getPackageDirectory(kind, id, version, env);
  await mkdir(path.join(dir, "screenshots"), { recursive: true });

  const hasScreenshot = options.screenshot !== false;
  const css = options.largeCss === true
    ? `html { --stremiox-oversized: ${"a".repeat(1024 * 1024 + 16)}; }\n`
    : `html { --stremiox-${id.replace(/[^a-z0-9]/g, "-")}: 1; }\n`;
  const files: Record<string, string> = { "theme.css": css };
  const manifestBase = {
    schemaVersion: 1,
    id,
    name: `Package ${id}`,
    version,
    author: "Tester",
    description: `Fixture ${id}`,
    stremioShellRange: shellRange,
    stremioUiBuild: uiBuild,
    files: { css: ["theme.css"], assets: [] as string[] },
    requires: options.requires ?? [],
    integrity: {} as Record<string, string>,
  };

  if (kind === "extension") {
    const source = `export function init() { return "${id}"; }\n`;
    files["main.js"] = source;
    delete files["theme.css"];
    Object.assign(manifestBase, {
      permissions: ["notice"],
      entrypoint: "main.js",
      files: { css: [], assets: [] },
    });
  }

  if (hasScreenshot) {
    files["screenshots/preview.png"] = "fake-png-bytes";
  }

  const integrity: Record<string, string> = {};
  for (const [relativePath, contents] of Object.entries(files)) {
    integrity[relativePath] = await hashText(contents);
    await writeFile(path.join(dir, ...relativePath.split("/")), contents);
    if (options.tamper && relativePath === "theme.css") {
      await writeFile(path.join(dir, relativePath), `${css}/* tampered */\n`);
    }
  }

  const manifest = {
    ...manifestBase,
    integrity: Object.fromEntries(
      Object.entries(integrity).filter(([key]) => key !== "screenshots/preview.png"),
    ),
  };
  await atomicWriteJson(path.join(dir, "manifest.json"), manifest);

  const size = Object.values(files).reduce((sum, value) => sum + Buffer.byteLength(value), 0);
  const entry: MarketplaceEntry = {
    kind,
    id,
    name: `Package ${id}`,
    version,
    author: "Tester",
    description: `Fixture ${id}`,
    publisher: "Local Test",
    license: "MIT",
    homepage: `https://example.invalid/${id}`,
    category: kind === "theme" ? "appearance" : "utility",
    changelog: "Initial release",
    publishedAt: "2026-01-01T00:00:00.000Z",
    size,
    trust: "local",
    screenshots: hasScreenshot ? ["screenshots/preview.png"] : [],
    integrity,
    compatibility: {
      stremioShellRange: shellRange,
      stremioUiBuild: uiBuild,
      serverHash: null,
    },
    dependencies: options.dependencies ?? [],
    source: options.source === undefined ? `packages/${kind}/${id}@${version}` : options.source,
    localDirectory: options.localDirectory ?? null,
  };
  return entry;
}

export async function writeCatalog(
  env: NodeJS.ProcessEnv,
  entries: readonly MarketplaceEntry[],
): Promise<void> {
  await atomicWriteJson(getCatalogPath(env), {
    version: 1,
    name: "Test catalog",
    updatedAt: "2026-01-01T00:00:00.000Z",
    entries,
  });
}

/** Deterministic shell channel for marketplace tests; never contacts the network. */
export function fixtureShellFetcher(
  shellVersion = "4.4.181",
  uiBuild = "test-build",
): ShellFetcher {
  const html = `<!doctype html><html><head><script src="blob.js?ver=${uiBuild}"></script></head><body></body></html>`;
  const bundle = `E.exports={displayName:"Stremio",name:"stremio",version:"${shellVersion}",website:"https://www.stremio.com"}`;
  return async (url) => ({
    status: 200,
    body: url.includes(`blob.js?ver=${uiBuild}`) ? bundle : html,
  });
}

export async function writeContext(
  env: NodeJS.ProcessEnv,
  shellVersion: string | null = "4.4.181",
  uiBuild: string | null = "test-build",
): Promise<void> {
  await atomicWriteJson(path.join(getMarketplaceHome(env), "installed.json"), {
    version: 1,
    context: {
      version: 1,
      shellVersion,
      uiBuild,
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    packages: [],
  } satisfies InstalledRegistry);
}

export async function readRegistry(env: NodeJS.ProcessEnv): Promise<InstalledRegistry> {
  const { readJsonFile } = await import("@stremiox/core");
  return readJsonFile<InstalledRegistry>(path.join(getMarketplaceHome(env), "installed.json"));
}

export async function readAudit(env: NodeJS.ProcessEnv): Promise<string[]> {
  const { readTextFile } = await import("@stremiox/core");
  const { getAuditLogPath } = await import("../src/index.js");
  try {
    const text = await readTextFile(getAuditLogPath(env));
    return text.split("\n").filter((line) => line.length > 0);
  } catch {
    return [];
  }
}
