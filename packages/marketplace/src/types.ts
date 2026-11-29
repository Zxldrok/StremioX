import type { DetectionResult } from "@stremiox/detector";

/** Local, offline-first marketplace model. No remote catalog is fetched in phase 11. */
export const MARKETPLACE_SCHEMA_VERSION = 1;

export type MarketplaceKind = "theme" | "extension";
export type MarketplaceTrust = "local" | "community" | "verified";
export type AuditDecision = "accepted" | "rejected" | "rolled-back" | "noop";
export type AuditAction =
  | "install"
  | "update"
  | "remove"
  | "sources-add"
  | "sources-remove";

export interface MarketplaceCompatibility {
  stremioShellRange: string;
  stremioUiBuild: string | null;
  serverHash: string | null;
}

export interface MarketplaceDependency {
  id: string;
  kind: MarketplaceKind;
  version: string | null;
}

export interface MarketplaceEntry {
  kind: MarketplaceKind;
  id: string;
  name: string;
  version: string;
  author: string | null;
  description: string | null;
  publisher: string | null;
  license: string | null;
  homepage: string | null;
  category: string | null;
  changelog: string | null;
  publishedAt: string;
  size: number;
  trust: MarketplaceTrust;
  screenshots: string[];
  /** Canonical SHA-256 map: relative POSIX path -> lowercase hex digest. */
  integrity: Record<string, string>;
  compatibility: MarketplaceCompatibility;
  dependencies: MarketplaceDependency[];
  /** Relative path under the marketplace home, or null when localDirectory is used. */
  source: string | null;
  /** Explicit local directory; must resolve inside the marketplace packages tree. */
  localDirectory: string | null;
}

export interface LocalCatalog {
  version: 1;
  name: string;
  updatedAt: string;
  entries: MarketplaceEntry[];
}

export interface CatalogSource {
  name: string;
  url: string;
  enabled: boolean;
  addedAt: string;
}

export interface CatalogSourcesFile {
  version: 1;
  sources: CatalogSource[];
}

/** Detector-shaped context persisted in marketplace installed.json. */
export interface MarketplaceContext {
  version: 1;
  shellVersion: string | null;
  uiBuild: string | null;
  updatedAt: string;
}

export interface InstalledPackageRecord {
  id: string;
  kind: MarketplaceKind;
  version: string;
  source: string;
  digest: string;
  packagePath: string;
  installedAt: string;
}

export interface InstalledRegistry {
  version: 1;
  context: MarketplaceContext;
  packages: InstalledPackageRecord[];
}

export interface AuditEntry {
  version: 1;
  at: string;
  action: AuditAction;
  source: string;
  digest: string;
  decision: AuditDecision;
  id: string | null;
  kind: MarketplaceKind | null;
  fromVersion: string | null;
  toVersion: string | null;
  reason: string | null;
}

export interface ResolvedPackage {
  entry: MarketplaceEntry;
  root: string;
  manifest: import("@stremiox/themes").ThemeManifest | import("@stremiox/extensions").ExtensionManifest;
  /** Absolute paths of screenshots, resolved inside the package directory. */
  screenshotPaths: string[];
  compatibilityIssues: string[];
  digest: string;
}

export interface MarketplaceCommonOptions {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  /** Explicit detector context override (shellVersion/uiBuild). */
  compatibility?: {
    shellVersion?: string | null;
    uiBuild?: string | null;
  };
  /** Optional read-only detector result supplied by a caller; never discovered implicitly. */
  detection?: DetectionResult;
}

export interface InstallOptions extends MarketplaceCommonOptions {
  version?: string;
  source?: string;
}

export interface UpdateOptions extends MarketplaceCommonOptions {
  checkOnly?: boolean;
  version?: string;
  source?: string;
}

export interface RemoveOptions extends MarketplaceCommonOptions {
  source?: string;
}

export interface BrowseOptions {
  env?: NodeJS.ProcessEnv;
  kind?: MarketplaceKind;
}

export interface InstalledStep {
  id: string;
  kind: MarketplaceKind;
  version: string;
  path: string;
}

export interface MarketplaceInstallResult {
  id: string;
  kind: MarketplaceKind;
  version: string;
  source: string;
  digest: string;
  order: InstalledStep[];
  skipped: string[];
}

export interface MarketplaceShowResult {
  entry: MarketplaceEntry;
  manifest: import("@stremiox/themes").ThemeManifest | import("@stremiox/extensions").ExtensionManifest;
  screenshots: string[];
  installedVersion: string | null;
  dependencies: Array<{
    id: string;
    kind: MarketplaceKind;
    version: string;
    available: boolean;
  }>;
  compatibilityIssues: string[];
  digest: string;
}

export interface MarketplaceUpdateInfo {
  id: string;
  kind: MarketplaceKind;
  currentVersion: string;
  availableVersion: string;
  updateAvailable: boolean;
  source: string;
  digest: string;
}

export interface MarketplaceUpdateResult extends MarketplaceUpdateInfo {
  applied: boolean;
  checkOnly: boolean;
  rolledBack: boolean;
  recoveredAt: string | null;
}

export interface MarketplaceRemoveResult {
  id: string;
  kind: MarketplaceKind;
  version: string;
  recoveredAt: string;
  source: string;
  digest: string;
}

export interface SourcesRefreshResult {
  fetched: number;
  updated: number;
  offline: boolean;
  reason: string;
}
