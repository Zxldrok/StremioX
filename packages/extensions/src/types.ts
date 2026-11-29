export const EXTENSION_SCHEMA_VERSION = 1;
export const MAX_EXTENSION_JS_BYTES = 256 * 1024;
export const MAX_EXTENSION_CSS_BYTES = 512 * 1024;

export const EXTENSION_PERMISSIONS = ["badge", "notice", "style-css"] as const;
export type ExtensionPermission = (typeof EXTENSION_PERMISSIONS)[number];

export const ACTION_PERMISSIONS: Record<string, ExtensionPermission> = {
  setBadgeText: "badge",
  showNotice: "notice",
};

export interface ExtensionFiles {
  css: string[];
  assets: string[];
}

export interface ExtensionManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  author: string | null;
  description: string | null;
  stremioShellRange: string;
  stremioUiBuild: string | null;
  permissions: ExtensionPermission[];
  entrypoint: string;
  files: ExtensionFiles;
  requires: string[];
  integrity: Record<string, string>;
}

export interface ExtensionCompatibilityContext {
  version: 1;
  shellVersion: string | null;
  uiBuild: string | null;
  updatedAt: string;
}

export interface ExtensionContextUpdate {
  shellVersion?: string | null;
  uiBuild?: string | null;
}

export interface ExtensionCompatibilityReport {
  compatible: boolean;
  status: "compatible" | "incompatible" | "unknown";
  issues: string[];
}

export interface InstalledExtensionEntry {
  id: string;
  root: string;
  manifest?: ExtensionManifest;
  issues: string[];
}

export interface ExtensionSummary {
  id: string;
  name: string;
  version: string | null;
  enabled: boolean;
  valid: boolean;
  compatible: boolean;
  permissions: ExtensionPermission[];
  shellRange: string | null;
  uiBuild: string | null;
  issues: string[];
}

export interface ExtensionInstallResult {
  id: string;
  name: string;
  version: string;
  path: string;
}

export interface ExtensionStateResult {
  enabledIds: string[];
  changedIds: string[];
}

export interface ExtensionUninstallResult {
  id: string;
  disabledIds: string[];
  recoveredAt: string;
}

export interface ExtensionRuntimeDescriptor {
  id: string;
  name: string;
  version: string;
  permissions: ExtensionPermission[];
  source: string;
}

export interface ExtensionCompositionResult {
  css: string;
  js: string;
  extensionIds: string[];
  issues: string[];
}

/** Integrity helpers for consumers (e.g. a Marketplace) that must require hashes. */
export interface IntegrityCoverage {
  files: string[];
  missingHashes: string[];
  complete: boolean;
}

export interface ExtensionIntegrityReport {
  complete: boolean;
  valid: boolean;
  missingHashes: string[];
  issues: string[];
}

export interface InstallExtensionOptions {
  source: string;
  env?: NodeJS.ProcessEnv;
  compatibility?: ExtensionContextUpdate;
}

export interface EnableExtensionOptions {
  env?: NodeJS.ProcessEnv;
}

export interface DisableExtensionOptions {
  env?: NodeJS.ProcessEnv;
}

export interface UninstallExtensionOptions {
  env?: NodeJS.ProcessEnv;
}
