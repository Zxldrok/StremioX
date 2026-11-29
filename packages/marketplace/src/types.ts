import type { DetectionResult, ShellFetcher } from "@stremiox/detector";

/** Marketplace schema shared by local catalogs and signed remote catalogs. */
export const MARKETPLACE_SCHEMA_VERSION = 1;

export const REMOTE_CATALOG_KIND = "stremiox-remote-catalog";
export const REMOTE_CATALOG_SCHEMA_VERSION = 1;
export const REMOTE_SIGNATURE_ALGORITHM = "ed25519";
export const CREATOR_MANIFEST_FILE = "stremiox.json";
export const CREATOR_MANIFEST_SCHEMA_VERSION = 1;

export type MarketplaceKind = "theme" | "extension";
export type MarketplaceTrust = "local" | "community" | "verified";
export type SourceTrust = Exclude<MarketplaceTrust, "local">;
export type AuditDecision = "accepted" | "rejected" | "rolled-back" | "noop";
export type AuditAction =
  | "install"
  | "update"
  | "remove"
  | "sources-add"
  | "sources-remove"
  | "sources-refresh";

export interface MarketplaceCompatibility {
  stremioShellRange: string;
  stremioUiBuild: string | null;
  serverHash: string | null;
}

/** Resolved, secret-free marketplace state paths shared by the CLI and overlay. */
export interface MarketplaceStoragePaths {
  home: string;
  marketplace: string;
  catalog: string;
  sources: string;
  snapshots: string;
  installed: string;
  audit: string;
}

export interface MarketplaceDependency {
  id: string;
  kind: MarketplaceKind;
  version: string | null;
}

/** Immutable provenance attached to every entry coming from a signed remote source. */
export interface CatalogProvenance {
  source: string;
  url: string;
  trust: SourceTrust;
  keyIds: string[];
  signatureCount: number;
  priority: number;
  catalogDigest: string;
  catalogUpdatedAt: string;
  fetchedAt: string;
}

export type MarketplaceValidationStatus = "validated" | "pending" | "rejected";

/** Result of the central catalog's automated review, carried inside the signed document. */
export interface MarketplaceValidation {
  status: MarketplaceValidationStatus;
  validatedAt: string | null;
  checks: string[];
  workflowUrl?: string | null;
}

export interface CreatorLinks {
  documentation: string;
  guide: string;
  template: string;
  manifest: string;
  submit: string;
  rules: string;
  catalog: string;
}

export const CREATOR_LINKS: CreatorLinks = {
  documentation: "https://github.com/Zxldrok/StremioX/blob/main/docs/MARKETPLACE_PUBLISHERS.md",
  guide: "https://github.com/Zxldrok/StremioX/blob/main/docs/COMMUNITY_MARKETPLACE.md",
  template: "https://github.com/Zxldrok/StremioX/tree/main/templates/stremiox-addon-template",
  manifest: "https://github.com/Zxldrok/StremioX/blob/main/docs/COMMUNITY_MARKETPLACE.md#3-stremioxjson",
  submit: "https://github.com/Zxldrok/StremioX-Marketplace/pulls",
  rules: "https://github.com/Zxldrok/StremioX/blob/main/docs/MARKETPLACE_PUBLISHERS.md#5-safety-rules-for-publishers",
  catalog: "https://github.com/Zxldrok/StremioX-Marketplace",
};

export interface CreatorInfo {
  manifestFile: string;
  schemaVersion: number;
  kinds: MarketplaceKind[];
  extensionPermissions: string[];
  rules: string[];
  links: CreatorLinks;
}

/** Contributor-authored `stremiox.json` descriptor, before catalog publication. */
export interface CreatorManifest {
  schemaVersion: typeof CREATOR_MANIFEST_SCHEMA_VERSION;
  kind: MarketplaceKind;
  /** Optional forward-looking type label. Today only theme/extension packages install. */
  creationType?: string | null;
  id: string;
  name: string;
  version: string;
  author: string;
  authorUrl: string;
  repository: string;
  description: string;
  publisher: string | null;
  homepage: string | null;
  license: string;
  category: string;
  features: string[];
  screenshots: string[];
  changelog: string | null;
  publishedAt: string;
  compatibility: MarketplaceCompatibility;
  permissions: string[];
  dependencies: MarketplaceDependency[];
  /** POSIX path -> lowercase SHA-256 for every published file. */
  integrity: Record<string, string>;
}

export interface CreatorProjectValidation {
  manifest: CreatorManifest;
  entry: MarketplaceEntry;
  size: number;
  files: string[];
}

export interface CreatorTemplateOptions {
  kind: MarketplaceKind;
  id: string;
  name: string;
  author: string;
  authorUrl: string;
  repository: string;
  overwrite?: boolean;
}

export interface CreatorTemplateResult {
  directory: string;
  files: string[];
}

/** Parsed immutable GitHub raw base shared by local validation and PR validation. */
export interface CreatorRawBase {
  owner: string;
  repository: string;
  ref: string;
  subpath: string[];
  baseUrl: string;
  repositoryUrl: string;
}

export interface MarketplaceEntry {
  kind: MarketplaceKind;
  id: string;
  name: string;
  version: string;
  author: string | null;
  authorUrl?: string | null;
  description: string | null;
  publisher: string | null;
  license: string | null;
  homepage: string | null;
  repository?: string | null;
  category: string | null;
  /** Optional forward-looking type label; widgets are extensions with creationType 'widget'. */
  creationType?: string | null;
  features?: string[];
  permissions?: string[];
  validation?: MarketplaceValidation;
  /** Curated by the catalog publisher. Only trusted signed catalogs should set it. */
  featured?: boolean;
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
  /** Remote-only: relative path -> HTTPS URL. Keys must match `integrity` exactly. */
  files?: Record<string, string>;
  /** Remote-only provenance. Present only after verified signature and policy checks. */
  provenance?: CatalogProvenance;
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
  /** Human-readable label for GUI display. */
  label?: string | null;
  homepage?: string | null;
  /** Trust granted by the user to this source, never taken from the catalog itself. */
  trust: SourceTrust;
  /** keyId -> PEM-encoded Ed25519 public key. At least one key is required. */
  publicKeys: Record<string, string>;
  /** Number of distinct pinned keys that must sign a catalog. */
  minSignatures: number;
  /** Higher priority wins when several sources publish the same package version. */
  priority: number;
}

export interface CatalogSourcesFile {
  version: 1;
  sources: CatalogSource[];
}

export interface RemoteCatalogSignature {
  keyId: string;
  algorithm: typeof REMOTE_SIGNATURE_ALGORITHM;
  /** Lowercase hex Ed25519 signature over the canonical signed payload. */
  value: string;
}

export interface RemoteCatalogEnvelope {
  kind: typeof REMOTE_CATALOG_KIND;
  schemaVersion: typeof REMOTE_CATALOG_SCHEMA_VERSION;
  catalog: LocalCatalog;
  signatures: RemoteCatalogSignature[];
}

export interface RemoteCatalogSnapshot {
  version: 1;
  source: string;
  url: string;
  envelopeDigest: string;
  fetchedAt: string;
  provenance: CatalogProvenance;
  catalog: LocalCatalog;
}

export interface CatalogSnapshotsFile {
  version: 1;
  snapshots: RemoteCatalogSnapshot[];
}

export interface RemoteSignatureStatus {
  keyId: string;
  valid: boolean;
  reason: string | null;
}

export interface RemoteCatalogVerification {
  catalog: LocalCatalog;
  envelopeDigest: string;
  provenance: CatalogProvenance;
  signatures: RemoteSignatureStatus[];
}

export interface MarketplaceFetchResponse {
  status: number;
  body: Uint8Array;
  contentType?: string | null;
}

/** Injectable HTTPS fetcher. Production uses global fetch; tests use deterministic fixtures. */
export type MarketplaceFetcher = (url: string) => Promise<MarketplaceFetchResponse>;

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
  /** Present when the package came from a verified remote catalog. */
  origin?: CatalogProvenance | null;
  /** HTTPS file map used to materialize this package, when remote. */
  files?: Record<string, string> | null;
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
  compatibilityStatus: "compatible" | "incompatible" | "unknown";
  compatibilityIssues: string[];
  digest: string;
}

export interface MarketplaceFetchOptions {
  /** Test seam; the default implementation is HTTPS-only. */
  fetcher?: MarketplaceFetcher;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface MarketplaceCommonOptions extends MarketplaceFetchOptions {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  /** Explicit detector context override (shellVersion/uiBuild). */
  compatibility?: {
    shellVersion?: string | null;
    uiBuild?: string | null;
  };
  /** Optional read-only detector result supplied by a caller; never discovered implicitly. */
  detection?: DetectionResult;
  /** Exact shell channel to inspect; otherwise resolved from detection/env/default. */
  shellSourceUrl?: string;
  /** Test seam for shell asset reads; production uses the detector's fetcher. */
  shellFetcher?: ShellFetcher;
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

export type CatalogScope = "all" | "local" | "remote";

export interface BrowseOptions extends MarketplaceFetchOptions {
  env?: NodeJS.ProcessEnv;
  kind?: MarketplaceKind;
  scope?: CatalogScope;
  /** Restrict results to one registered source name. */
  source?: string;
}

/** GUI-oriented aggregate view of local state, remote snapshots and installed packages. */
export interface MarketplaceOverview {
  generatedAt: string;
  sources: Array<CatalogSource & { cachedAt: string | null; status: "cached" | "empty" }>;
  entries: MarketplaceEntry[];
  installed: InstalledRegistry["packages"];
  counts: {
    local: number;
    remote: number;
    themes: number;
    extensions: number;
    widgets: number;
  };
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
  compatibilityStatus: "compatible" | "incompatible" | "unknown";
  shellVersion: string | null;
  shellBuild: string | null;
  compatibilityIssues: string[];
  digest: string;
}

/** Metadata-only detail view for the GUI; never materializes package files. */
export interface MarketplaceEntryDetails {
  entry: MarketplaceEntry;
  installedVersion: string | null;
  dependencies: Array<{
    id: string;
    kind: MarketplaceKind;
    version: string;
    available: boolean;
  }>;
  compatibilityStatus: "compatible" | "incompatible" | "unknown";
  shellVersion: string | null;
  shellBuild: string | null;
  shellSourceUrl: string;
  shellDetectionMessage: string;
  compatibilityIssues: string[];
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

export interface SourceRefreshOutcome {
  source: string;
  url: string;
  status: "updated" | "unchanged" | "failed" | "disabled" | "invalid";
  message: string;
  signatureCount?: number;
  catalogDigest?: string;
}

export interface SourcesRefreshResult {
  fetched: number;
  updated: number;
  offline: boolean;
  reason: string;
  outcomes: SourceRefreshOutcome[];
}

export type SourceAuditStatus = "healthy" | "attention" | "disabled";

export interface SourceAuditEntry {
  name: string;
  url: string;
  label: string | null;
  homepage: string | null;
  trust: SourceTrust;
  enabled: boolean;
  keyIds: string[];
  minSignatures: number;
  priority: number;
  cachedAt: string | null;
  signedEntries: number;
  envelopeDigest: string | null;
  findings: string[];
  status: SourceAuditStatus;
}

export interface SourcesAuditResult {
  generatedAt: string;
  status: "ok" | "attention";
  localCatalogAvailable: boolean;
  sources: SourceAuditEntry[];
  summary: {
    total: number;
    healthy: number;
    attention: number;
    disabled: number;
    cached: number;
  };
  message: string;
}
