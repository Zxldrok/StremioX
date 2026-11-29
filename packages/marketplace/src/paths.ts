import path from "node:path";
import { getStremioXHome } from "@stremiox/core";
import type { MarketplaceKind } from "./types.js";

export function getMarketplaceHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getStremioXHome(env), "marketplace");
}

export function getCatalogPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getMarketplaceHome(env), "catalogs", "local.json");
}

export function getSourcesPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getMarketplaceHome(env), "catalogs", "sources.json");
}

export function getRemoteSnapshotsPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getMarketplaceHome(env), "catalogs", "remote-snapshots.json");
}

export function getInstalledPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getMarketplaceHome(env), "installed.json");
}

export function getAuditLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getMarketplaceHome(env), "audit-log.jsonl");
}

export function getPackagesHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getMarketplaceHome(env), "packages");
}

export function getPackageRelativePath(
  kind: MarketplaceKind,
  id: string,
  version: string,
): string {
  return `packages/${kind}/${id}@${version}`;
}

export function getPackageDirectory(
  kind: MarketplaceKind,
  id: string,
  version: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(getPackagesHome(env), kind, `${id}@${version}`);
}

/** Relative paths are POSIX-style and always start below the marketplace home. */
export function resolveFromMarketplaceHome(
  relativePath: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.resolve(getMarketplaceHome(env), ...relativePath.split("/"));
}
