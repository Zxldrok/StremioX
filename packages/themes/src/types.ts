export const THEME_SCHEMA_VERSION = 1;
export const MAX_THEME_CSS_BYTES = 1024 * 1024;

export interface ThemeFiles {
  css: string[];
  assets: string[];
}

export interface ThemeManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  author: string | null;
  description: string | null;
  stremioShellRange: string;
  stremioUiBuild: string | null;
  files: ThemeFiles;
  requires: string[];
  integrity: Record<string, string>;
}

export interface ThemeCompatibilityContext {
  version: 1;
  shellVersion: string | null;
  uiBuild: string | null;
  updatedAt: string;
}

export interface ThemeContextUpdate {
  shellVersion?: string | null;
  uiBuild?: string | null;
}

export interface ThemeCompatibilityReport {
  compatible: boolean;
  status: "compatible" | "incompatible" | "unknown";
  issues: string[];
}

export interface InstalledThemeEntry {
  id: string;
  root: string;
  manifest?: ThemeManifest;
  issues: string[];
}

export interface ThemeSummary {
  id: string;
  name: string;
  version: string | null;
  enabled: boolean;
  valid: boolean;
  compatible: boolean;
  shellRange: string | null;
  uiBuild: string | null;
  issues: string[];
}

export interface ThemeInstallResult {
  id: string;
  name: string;
  version: string;
  path: string;
}

export interface ThemeStateResult {
  enabledIds: string[];
  changedIds: string[];
}

export interface ThemeUninstallResult {
  id: string;
  disabledIds: string[];
  recoveredAt: string;
}

export interface ThemeCompositionResult {
  css: string;
  themeIds: string[];
  issues: string[];
}

/** Integrity helpers for consumers (e.g. a Marketplace) that must require hashes. */
export interface IntegrityCoverage {
  files: string[];
  missingHashes: string[];
  complete: boolean;
}

export interface ThemeIntegrityReport {
  complete: boolean;
  valid: boolean;
  missingHashes: string[];
  issues: string[];
}

export interface InstallThemeOptions {
  source: string;
  env?: NodeJS.ProcessEnv;
  compatibility?: ThemeContextUpdate;
}

export interface EnableThemeOptions {
  env?: NodeJS.ProcessEnv;
}

export interface DisableThemeOptions {
  env?: NodeJS.ProcessEnv;
}

export interface UninstallThemeOptions {
  env?: NodeJS.ProcessEnv;
}
