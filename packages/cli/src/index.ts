import {
  createBackup,
  listBackups,
  restoreBackup,
  verifyBackup,
  type BackupManifest,
  type BackupSummary,
  type BackupVerification,
  type RestoreReport,
} from "@stremiox/backup";
import {
  fail,
  isFile,
  isWindowsProcessRunning,
  ok,
  STREMIOX_VERSION,
  type OperationResult,
  type OperationStatus,
} from "@stremiox/core";
import {
  collectDoctorReport,
  type DoctorReport,
  type DoctorStatus,
} from "@stremiox/doctor";
import {
  defaultShortcutPaths,
  detectShellRuntime,
  detectStremioInstallation,
  type DetectionResult,
} from "@stremiox/detector";
import {
  addDefaultSources,
  addSource,
  auditSources,
  browseCatalog,
  getMarketplaceOverview,
  getMarketplaceStoragePaths,
  installFromCatalog,
  listSources,
  loadSnapshots,
  refreshSources,
  removeFromCatalog,
  removeSource,
  showPackage,
  updateFromCatalog,
  getCreatorInfo,
  validateCreatorProject,
  writeCreatorTemplate,
  type CatalogSource,
  type CreatorInfo,
  type CreatorProjectValidation,
  type CreatorTemplateResult,
  type MarketplaceEntry,
  type MarketplaceInstallResult,
  type MarketplaceOverview,
  type MarketplaceRemoveResult,
  type MarketplaceStoragePaths,
  type MarketplaceShowResult,
  type MarketplaceUpdateResult,
  type SourcesAuditResult,
  type SourcesRefreshResult,
  type SourceTrust,
} from "@stremiox/marketplace";
import {
  disableExtension,
  enableExtension,
  installExtension,
  listExtensions,
  uninstallExtension,
  writeExtensionContext,
  type ExtensionInstallResult,
  type ExtensionStateResult,
  type ExtensionSummary,
  type ExtensionUninstallResult,
} from "@stremiox/extensions";
import {
  DEFAULT_OVERLAY_PORT,
  DEFAULT_SOURCE_URL,
  DEFAULT_UI_BUILD,
  createOverlayServer,
  getOverlayStatus,
  startOverlayDaemon,
  stopOverlayDaemon,
  type OverlayRuntimeState,
  type OverlayStateFile,
} from "@stremiox/overlay";
import {
  disableTheme,
  enableTheme,
  installTheme,
  listThemes,
  uninstallTheme,
  writeThemeContext,
  type ThemeInstallResult,
  type ThemeStateResult,
  type ThemeSummary,
  type ThemeUninstallResult,
} from "@stremiox/themes";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { powershellCompletionScript } from "./completion.js";
import {
  applyPatch,
  readActivePatch,
  removePatch,
  type ApplyPatchResult,
  type PatchPlan,
  type RemovePatchResult,
  type StrategyId,
} from "@stremiox/patcher";

const CLI_VERSION = STREMIOX_VERSION;

const HELP = `StremioX ${CLI_VERSION}

Usage:
  stremiox --help
  stremiox --version
  stremiox detect [--json]
  stremiox backup create [--label <text>] [--path <file> ...] [--json]
  stremiox backup list [--json]
  stremiox backup verify <id> [--json]
  stremiox backup restore <id> --confirm [--json]
  stremiox apply --strategy <managed-launcher|shortcut-arguments> --webui-url <url> [--shortcut <path>] --confirm [--json]
  stremiox remove --confirm [--json]
  stremiox install [--confirm] [--strategy <managed-launcher|shortcut-arguments>] [--shortcut <path>] [--port <11470>] [--no-overlay] [--json]
  stremiox uninstall [--confirm] [--json]
  stremiox update [--check] [--confirm] [--json]
  stremiox doctor [--offline] [--json]
  stremiox status [--json]
  stremiox overlay start [--port <11470>] [--backend-port <11471>] [--source <url>] [--ui-build <id>] [--json]
  stremiox overlay status [--json]
  stremiox overlay stop [--json]
  stremiox overlay serve  (internal foreground server used by start)
  stremiox themes list [--json]
  stremiox themes install <directory> [--shell-version <x.y.z>] [--ui-build <id>] [--json]
  stremiox themes enable <id> [--json]
  stremiox themes disable <id> [--json]
  stremiox themes uninstall <id> --confirm [--json]
  stremiox extensions list [--json]
  stremiox extensions install <directory> [--shell-version <x.y.z>] [--ui-build <id>] [--json]
  stremiox extensions enable <id> [--json]
  stremiox extensions disable <id> [--json]
  stremiox extensions uninstall <id> --confirm [--json]
  stremiox marketplace browse [--kind <theme|extension>] [--scope <all|local|remote>] [--source <name>] [--json]
  stremiox marketplace show <id> [--scope <all|local|remote>] [--source <name>] [--json]
  stremiox marketplace overview [--scope <all|local|remote>] [--source <name>] [--json]
  stremiox marketplace install <id> [--version <x.y.z>] [--source <name|local>] --confirm [--shell-version <x.y.z>] [--ui-build <id>] [--json]
  stremiox marketplace update <id> [--check] [--version <x.y.z>] [--source <name|local>] --confirm [--shell-version <x.y.z>] [--ui-build <id>] [--json]
  stremiox marketplace remove <id> --confirm [--json]
  stremiox marketplace sources list [--json]
  stremiox marketplace sources paths [--json]
  stremiox marketplace sources audit [--json]
  stremiox marketplace sources add-default --confirm [--json]
  stremiox marketplace sources add <name> <url> --confirm [--key-id <id> --public-key <pem|@file>] [--public-keys <json|@file>] [--trust <community|verified>] [--min-signatures <n>] [--priority <n>] [--label <text>] [--homepage <url>] [--json]
  stremiox marketplace sources remove <name> --confirm [--json]
  stremiox marketplace sources refresh [--json]
  stremiox marketplace publish info [--json]
  stremiox marketplace publish validate <path> --raw-base <url> [--json]
  stremiox marketplace publish template <directory> --kind <theme|extension> --id <id> --name <text> --author <text> --author-url <url> --repository <url> [--force] [--json]
  stremiox completion powershell
  stremiox completion pwsh

  'market' is an alias for 'marketplace'. Catalogs fetch only on explicit refresh; browsing uses verified cached snapshots. Install/update may download verified package bytes.

Implemented commands:
  --help                    Show this help text
  --version                 Show CLI version
  detect                    Detect and validate an official Stremio installation
  backup create             Create an immutable backup of protected files
  backup list               List stored backups
  backup verify             Verify backup integrity and original-file drift
  backup restore            Restore a verified backup after explicit confirmation
  apply                     Apply a reversible launcher/shortcut patch
  remove                    Remove the active patch and restore its original state
  install                   One-step customization: detect, patch and start the overlay
  uninstall                 Remove the active customization and stop the overlay
  update [--check] [--confirm] Check for a newer release and optionally apply it
  status                    Show the active patch
  overlay start             Start the local UI overlay server
  overlay status            Show local overlay runtime state
  overlay stop              Stop the local overlay server
  themes list               List installed themes and their state
  themes install            Install a local theme package into StremioX state
  themes enable             Enable a theme and its dependencies
  themes disable            Disable a theme and dependent themes
  themes uninstall          Uninstall a theme into recovery storage
  extensions list           List installed extensions and permissions
  extensions install        Install a local sandboxed extension package
  extensions enable         Enable an extension and its dependencies
  extensions disable        Disable an extension and dependent extensions
  extensions uninstall      Uninstall an extension into recovery storage
  marketplace browse        Browse the local catalog and verified cached snapshots
  marketplace show          Show catalog metadata, provenance and local screenshot paths
  marketplace overview      Show a GUI-shaped aggregate of sources, entries and installed state
  marketplace install       Verify and install a local or signed remote package with dependencies
  marketplace update        Update an installed package or check cached catalogs for updates
  marketplace remove        Uninstall a package through the recovery-preserving API
  marketplace sources       Manage signed sources and explicitly refresh verified snapshots
  marketplace publish       Generate, validate and document creator-owned GitHub projects
  completion powershell     Print a static PowerShell argument completer (pwsh is an alias)
`;

interface CreateBackupArgs {
  label?: string;
  paths: string[];
  json: boolean;
}

interface ApplyArgs {
  strategy?: StrategyId;
  webuiUrl?: string;
  shortcutPath?: string;
  confirmed: boolean;
  json: boolean;
}

interface RemoveArgs {
  confirmed: boolean;
  json: boolean;
}

interface InstallArgs {
  confirmed: boolean;
  json: boolean;
  strategy?: StrategyId;
  shortcutPath?: string;
  port?: number;
  noOverlay: boolean;
}

interface UpdateArgs {
  check: boolean;
  confirm: boolean;
  json: boolean;
}

interface InstallResult {
  plan: PatchPlan;
  overlay?: OverlayStateFile;
  backupIds: string[];
}

interface UninstallResult {
  removed: string[];
  restored: string[];
  backupIds: string[];
  overlayStopped: boolean;
}

interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  checkOnly: boolean;
  applied: boolean;
  appliedVersion: string | null;
  installer: string | null;
}

interface DoctorArgs {
  offline: boolean;
  json: boolean;
}

interface OverlayStartArgs {
  port?: number;
  backendPort?: number | null;
  sourceUrl?: string;
  uiBuild?: string;
  json: boolean;
}

interface PackageInstallArgs {
  source?: string;
  shellVersion?: string;
  uiBuild?: string;
  json: boolean;
}

interface PackageIdArgs {
  id?: string;
  json: boolean;
  confirm: boolean;
}

interface MarketplaceArgs {
  positionals: string[];
  kind?: "theme" | "extension";
  scope?: "all" | "local" | "remote";
  source?: string;
  version?: string;
  shellVersion?: string;
  uiBuild?: string;
  trust?: SourceTrust;
  keyId?: string;
  publicKey?: string;
  publicKeys?: string;
  label?: string;
  homepage?: string;
  minSignatures?: number;
  priority?: number;
  rawBase?: string;
  id?: string;
  name?: string;
  author?: string;
  authorUrl?: string;
  repository?: string;
  check: boolean;
  confirm: boolean;
  force: boolean;
  json: boolean;
}

interface SourcesPathsResult {
  paths: MarketplaceStoragePaths;
  counts: { sources: number; snapshots: number; packages: number };
}

function printHelp(): void {
  process.stdout.write(HELP);
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function exitCodeForStatus(status: OperationStatus): number {
  switch (status) {
    case "ok":
      return 0;
    case "cancelled":
      return 2;
    case "needs-backup":
    case "incompatible":
      return 3;
    default:
      return 1;
  }
}

function emitOperation<T>(
  result: OperationResult<T>,
  asJson: boolean,
  formatter?: (data: T) => void,
): number {
  if (asJson) {
    printJson(result);
  } else {
    process.stdout.write(`${result.message}\n`);
    if (result.data && formatter) formatter(result.data);
  }
  return exitCodeForStatus(result.status);
}

function printDetection(result: DetectionResult): void {
  process.stdout.write(`Status: ${result.status}\n`);
  process.stdout.write(`Message: ${result.message}\n`);
  if (result.installation) {
    const installation = result.installation;
    process.stdout.write(`Version: ${installation.version ?? "unknown"}\n`);
    process.stdout.write(`Publisher: ${installation.publisher ?? "unknown"}\n`);
    process.stdout.write(`Install path: ${installation.root}\n`);
    process.stdout.write(`Executable: ${installation.executablePath}\n`);
    process.stdout.write(`Confidence: ${installation.confidence}\n`);
    process.stdout.write(`Sources: ${installation.sources.join(", ")}\n`);
    if (installation.serverHash) {
      process.stdout.write(`server.js SHA-256: ${installation.serverHash}\n`);
    }
  }
  if (result.candidates.length > 0) {
    process.stdout.write(`Candidates: ${result.candidates.join(", ")}\n`);
  }
  for (const warning of result.warnings) {
    process.stdout.write(`Warning: ${warning}\n`);
  }
}

function printBackupManifest(manifest: BackupManifest): void {
  process.stdout.write(`Backup ID: ${manifest.id}\n`);
  process.stdout.write(`Created: ${manifest.createdAt}\n`);
  process.stdout.write(`Files: ${manifest.files.length}\n`);
  if (manifest.label) process.stdout.write(`Label: ${manifest.label}\n`);
}

function printBackupSummaries(summaries: readonly BackupSummary[]): void {
  if (summaries.length === 0) {
    process.stdout.write("No backups found.\n");
    return;
  }
  for (const summary of summaries) {
    process.stdout.write(
      `${summary.id}  ${summary.createdAt}  files=${summary.fileCount}  readable=${summary.readable}  integrity=${summary.integrity}${
        summary.label ? `  label=${summary.label}` : ""
      }\n`,
    );
  }
}

function printVerification(verification: BackupVerification): void {
  process.stdout.write(`Backup: ${verification.id}\n`);
  process.stdout.write(`Valid: ${verification.valid}\n`);
  process.stdout.write(`Drift detected: ${verification.drift}\n`);
  for (const issue of verification.issues) {
    process.stdout.write(`Issue: ${issue}\n`);
  }
  for (const warning of verification.warnings) {
    process.stdout.write(`Warning: ${warning}\n`);
  }
  for (const file of verification.files) {
    process.stdout.write(
      `File: ${file.originalPath} backup=${file.backupHashValid ? "ok" : "bad"} original=${file.originalHashValid === null ? "missing" : file.originalHashValid ? "ok" : "changed"}\n`,
    );
  }
}

function printRestoreReport(report: RestoreReport): void {
  process.stdout.write(`Restored backup: ${report.backupId}\n`);
  process.stdout.write(`Safety backup: ${report.safetyBackupId}\n`);
  process.stdout.write(`Restored files: ${report.restoredFiles.length}\n`);
}

function printPatchPlan(plan: PatchPlan): void {
  process.stdout.write(`Strategy: ${plan.strategyId}\n`);
  process.stdout.write(`Web UI URL: ${plan.webuiUrl}\n`);
  process.stdout.write(`Applied: ${plan.createdAt}\n`);
  for (const target of plan.targets) {
    process.stdout.write(`Target: ${target.path} (${target.action})\n`);
  }
}

function printApplyResult(result: ApplyPatchResult): void {
  printPatchPlan(result.plan);
  process.stdout.write(`Backup IDs: ${result.backupIds.join(", ") || "none"}\n`);
}

function printRemoveResult(result: RemovePatchResult): void {
  process.stdout.write(`Removed: ${result.removed.join(", ") || "none"}\n`);
  process.stdout.write(`Restored: ${result.restored.join(", ") || "none"}\n`);
  process.stdout.write(`Backup IDs: ${result.backupIds.join(", ") || "none"}\n`);
}

function printInstallResult(result: InstallResult): void {
  printPatchPlan(result.plan);
  process.stdout.write(`Backup IDs: ${result.backupIds.join(", ") || "none"}\n`);
  if (result.overlay) {
    process.stdout.write(`Overlay: http://127.0.0.1:${result.overlay.port}/\n`);
  } else {
    process.stdout.write("Overlay: not started\n");
  }
}

function printUninstallResult(result: UninstallResult): void {
  printRemoveResult(result);
  process.stdout.write(`Overlay stopped: ${result.overlayStopped ? "yes" : "no"}\n`);
}

function printUpdateResult(result: UpdateCheckResult): void {
  process.stdout.write(`Current: ${result.currentVersion}\n`);
  process.stdout.write(`Latest: ${result.latestVersion}\n`);
  process.stdout.write(`Update available: ${result.updateAvailable ? "yes" : "no"}\n`);
  if (result.applied) {
    process.stdout.write(`Applied: ${result.appliedVersion ?? result.latestVersion}\n`);
  } else if (result.updateAvailable && !result.checkOnly) {
    process.stdout.write("Apply it with: stremiox update --confirm\n");
  }
}

const DOCTOR_MARKERS: Record<DoctorReport["status"], string> = {
  ok: "OK",
  attention: "WARN",
  error: "FAIL",
};

const CHECK_MARKERS: Record<DoctorStatus, string> = {
  pass: "OK",
  warn: "WARN",
  fail: "FAIL",
  skip: "SKIP",
};

function printDoctorReport(report: DoctorReport): void {
  process.stdout.write(`StremioX doctor ${report.version} (${report.mode})\n`);
  process.stdout.write(`Overall: ${DOCTOR_MARKERS[report.status]}\n`);
  for (const check of report.checks) {
    process.stdout.write(`${CHECK_MARKERS[check.status].padEnd(5)} ${check.label}: ${check.detail}\n`);
  }
  process.stdout.write(
    `Summary: ${report.summary.pass} pass, ${report.summary.warn} warn, ` +
      `${report.summary.fail} fail, ${report.summary.skip} skip\n`,
  );
}

function printStatus(plan: PatchPlan | undefined, asJson: boolean): void {
  if (asJson) {
    printJson({ activePatch: plan ?? null });
    return;
  }
  if (!plan) {
    process.stdout.write("No active StremioX patch.\n");
    return;
  }
  printPatchPlan(plan);
}

function printOverlayStateFile(state: OverlayStateFile): void {
  process.stdout.write(`Port: ${state.port}\n`);
  process.stdout.write(`Source: ${state.sourceUrl}\n`);
  process.stdout.write(`UI build: ${state.uiBuild}\n`);
  process.stdout.write(`Backend port: ${state.backendPort ?? "auto"}\n`);
  process.stdout.write(`Started: ${state.startedAt}\n`);
}

function printOverlayRuntimeState(state: OverlayRuntimeState): void {
  process.stdout.write(`Status: ${state.status}\n`);
  process.stdout.write(`URL: http://${state.host}:${state.port}/\n`);
  process.stdout.write(`Source: ${state.sourceUrl}\n`);
  process.stdout.write(`UI build: ${state.uiBuild}\n`);
  process.stdout.write(`Active backend: ${state.activeBackendHost ?? "none"}:${state.activeBackendPort ?? "none"}\n`);
  process.stdout.write(`Requests: ${state.requestCount}\n`);
}

function printThemeInstallResult(result: ThemeInstallResult): void {
  process.stdout.write(`ID: ${result.id}\n`);
  process.stdout.write(`Name: ${result.name}\n`);
  process.stdout.write(`Version: ${result.version}\n`);
  process.stdout.write(`Installed: ${result.path}\n`);
}

function printThemeSummaries(themes: readonly ThemeSummary[]): void {
  if (themes.length === 0) {
    process.stdout.write("No themes installed.\n");
    return;
  }
  for (const theme of themes) {
    process.stdout.write(
      `${theme.id}@${theme.version ?? "unknown"}  enabled=${theme.enabled}  valid=${theme.valid}  compatible=${theme.compatible}  shell=${theme.shellRange ?? "?"}  ui=${theme.uiBuild ?? "any"}\n`,
    );
    for (const issue of theme.issues) process.stdout.write(`  Issue: ${issue}\n`);
  }
}

function printThemeStateResult(result: ThemeStateResult): void {
  process.stdout.write(`Enabled: ${result.enabledIds.join(", ") || "none"}\n`);
  process.stdout.write(`Changed: ${result.changedIds.join(", ") || "none"}\n`);
}

function printThemeUninstallResult(result: ThemeUninstallResult): void {
  process.stdout.write(`Uninstalled: ${result.id}\n`);
  process.stdout.write(`Disabled: ${result.disabledIds.join(", ") || "none"}\n`);
  process.stdout.write(`Recovery path: ${result.recoveredAt}\n`);
}

function printExtensionInstallResult(result: ExtensionInstallResult): void {
  process.stdout.write(`ID: ${result.id}\n`);
  process.stdout.write(`Name: ${result.name}\n`);
  process.stdout.write(`Version: ${result.version}\n`);
  process.stdout.write(`Installed: ${result.path}\n`);
}

function printExtensionSummaries(extensions: readonly ExtensionSummary[]): void {
  if (extensions.length === 0) {
    process.stdout.write("No extensions installed.\n");
    return;
  }
  for (const extension of extensions) {
    process.stdout.write(
      `${extension.id}@${extension.version ?? "unknown"}  enabled=${extension.enabled}  valid=${extension.valid}  compatible=${extension.compatible}  permissions=${extension.permissions.join(",") || "none"}  shell=${extension.shellRange ?? "?"}  ui=${extension.uiBuild ?? "any"}\n`,
    );
    for (const issue of extension.issues) process.stdout.write(`  Issue: ${issue}\n`);
  }
}

function printExtensionStateResult(result: ExtensionStateResult): void {
  process.stdout.write(`Enabled: ${result.enabledIds.join(", ") || "none"}\n`);
  process.stdout.write(`Changed: ${result.changedIds.join(", ") || "none"}\n`);
}

function printExtensionUninstallResult(result: ExtensionUninstallResult): void {
  process.stdout.write(`Uninstalled: ${result.id}\n`);
  process.stdout.write(`Disabled: ${result.disabledIds.join(", ") || "none"}\n`);
  process.stdout.write(`Recovery path: ${result.recoveredAt}\n`);
}

function printCatalogEntries(entries: readonly MarketplaceEntry[]): void {
  if (entries.length === 0) {
    process.stdout.write("No catalog packages found.\n");
    return;
  }
  for (const entry of entries) {
    const origin = entry.provenance === undefined
      ? "local"
      : `${entry.provenance.source}/${entry.provenance.trust}/${entry.provenance.signatureCount}sig`;
    process.stdout.write(
      `${entry.kind}/${entry.id}@${entry.version}  name=${entry.name}  trust=${entry.trust}  origin=${origin}  category=${entry.category ?? "none"}  screenshots=${entry.screenshots.length}\n`,
    );
  }
}

function printShowResult(result: MarketplaceShowResult): void {
  const { entry } = result;
  process.stdout.write(
    `${entry.kind}/${entry.id}@${entry.version}  name=${entry.name}  author=${entry.author ?? "unknown"}  publisher=${entry.publisher ?? "unknown"}\n`,
  );
  process.stdout.write(`Description: ${entry.description ?? "none"}\n`);
  process.stdout.write(`License: ${entry.license ?? "unknown"}  Homepage: ${entry.homepage ?? "none"}\n`);
  process.stdout.write(`Category: ${entry.category ?? "none"}  Published: ${entry.publishedAt}  Size: ${entry.size} bytes\n`);
  const origin = entry.provenance === undefined
    ? "local catalog"
    : `${entry.provenance.source} (${entry.provenance.trust}, ${entry.provenance.signatureCount} signature(s), digest ${entry.provenance.catalogDigest}, fetched ${entry.provenance.fetchedAt})`;
  process.stdout.write(`Trust: ${entry.trust}  Origin: ${origin}  Digest: ${result.digest}\n`);
  process.stdout.write(`Compatibility: ${entry.compatibility.stremioShellRange} / ui=${entry.compatibility.stremioUiBuild ?? "any"}  status=${result.compatibilityStatus}\n`);
  process.stdout.write(`Detected shell: ${result.shellVersion ?? "unknown"}  build=${result.shellBuild ?? "unknown"}\n`);
  process.stdout.write(`Installed version: ${result.installedVersion ?? "not installed"}\n`);
  if (entry.changelog) process.stdout.write(`Changelog: ${entry.changelog}\n`);
  for (const dependency of result.dependencies) {
    process.stdout.write(`Requires: ${dependency.kind}/${dependency.id}@${dependency.version} available=${dependency.available}\n`);
  }
  for (const issue of result.compatibilityIssues) {
    process.stdout.write(`Compatibility issue: ${issue}\n`);
  }
  for (const screenshot of result.screenshots) {
    process.stdout.write(`Screenshot: ${screenshot}\n`);
  }
}

function printMarketplaceInstallResult(result: MarketplaceInstallResult): void {
  process.stdout.write(`Installed: ${result.kind}/${result.id}@${result.version}\n`);
  process.stdout.write(`Source: ${result.source}  Digest: ${result.digest}\n`);
  process.stdout.write(`Order: ${result.order.map((item) => `${item.kind}/${item.id}@${item.version}`).join(", ") || "none"}\n`);
  process.stdout.write(`Skipped: ${result.skipped.join(", ") || "none"}\n`);
}

function printMarketplaceUpdateResult(result: MarketplaceUpdateResult): void {
  process.stdout.write(
    `${result.id}: ${result.currentVersion} -> ${result.availableVersion}  available=${result.updateAvailable}  applied=${result.applied}  checkOnly=${result.checkOnly}  rolledBack=${result.rolledBack}\n`,
  );
  if (result.recoveredAt) process.stdout.write(`Recovery path: ${result.recoveredAt}\n`);
}

function printMarketplaceRemoveResult(result: MarketplaceRemoveResult): void {
  process.stdout.write(`Removed: ${result.kind}/${result.id}@${result.version}\n`);
  process.stdout.write(`Recovery path: ${result.recoveredAt}\n`);
}

function printSources(sources: readonly CatalogSource[]): void {
  if (sources.length === 0) {
    process.stdout.write("No catalog sources recorded.\n");
    return;
  }
  for (const source of sources) {
    process.stdout.write(
      `${source.name}  ${source.url}  enabled=${source.enabled}  trust=${source.trust}  keys=${Object.keys(source.publicKeys).length}  min=${source.minSignatures}  priority=${source.priority}  added=${source.addedAt}\n`,
    );
  }
}

function printSource(source: CatalogSource): void {
  process.stdout.write(`Name: ${source.name}${source.label === undefined || source.label === null ? "" : ` (${source.label})`}\n`);
  process.stdout.write(`URL: ${source.url}\n`);
  process.stdout.write(`Enabled: ${source.enabled}  Trust: ${source.trust}  Priority: ${source.priority}\n`);
  process.stdout.write(`Pinned keys: ${Object.keys(source.publicKeys).sort().join(", ") || "none"}\n`);
  process.stdout.write(`Minimum signatures: ${source.minSignatures}\n`);
}

function printSourcesAudit(result: SourcesAuditResult): void {
  process.stdout.write(`Source audit: ${result.status}\n`);
  process.stdout.write(
    `Local catalog: ${result.localCatalogAvailable ? "available" : "unavailable"}  ` +
      `Healthy: ${result.summary.healthy}  Attention: ${result.summary.attention}  ` +
      `Disabled: ${result.summary.disabled}  Cached: ${result.summary.cached}\n`,
  );
  for (const source of result.sources) {
    process.stdout.write(
      `  ${source.name}: ${source.status}  trust=${source.trust}  ` +
        `keys=${source.keyIds.join(",") || "none"}  min=${source.minSignatures}  ` +
        `signed=${source.signedEntries}  cached=${source.cachedAt ?? "never"}\n`,
    );
    for (const finding of source.findings) process.stdout.write(`    - ${finding}\n`);
  }
}

function printSourcesRefresh(result: SourcesRefreshResult): void {
  process.stdout.write(`Fetched: ${result.fetched}  Updated: ${result.updated}  Offline: ${result.offline}\n`);
  process.stdout.write(`${result.reason}\n`);
  for (const outcome of result.outcomes) {
    const digest = outcome.catalogDigest === undefined ? "" : `  digest=${outcome.catalogDigest}`;
    process.stdout.write(`  ${outcome.source}: ${outcome.status} — ${outcome.message}${digest}\n`);
  }
}

function printSourcesPaths(result: SourcesPathsResult): void {
  process.stdout.write(`Home: ${result.paths.home}\n`);
  process.stdout.write(`Sources: ${result.paths.sources}\n`);
  process.stdout.write(`Snapshots: ${result.paths.snapshots}\n`);
  process.stdout.write(`Catalog: ${result.paths.catalog}\n`);
  process.stdout.write(`Installed: ${result.paths.installed}\n`);
  process.stdout.write(`Audit: ${result.paths.audit}\n`);
  process.stdout.write(
    `Counts: sources=${result.counts.sources}  snapshots=${result.counts.snapshots}  packages=${result.counts.packages}\n`,
  );
}

function printMarketplaceOverview(overview: MarketplaceOverview): void {
  process.stdout.write(
    `Generated: ${overview.generatedAt}  Entries: ${overview.entries.length}  Installed: ${overview.installed.length}\n`,
  );
  process.stdout.write(
    `Counts: local=${overview.counts.local} remote=${overview.counts.remote} themes=${overview.counts.themes} extensions=${overview.counts.extensions} widgets=${overview.counts.widgets}\n`,
  );
  for (const source of overview.sources) {
    process.stdout.write(`  Source ${source.name}: ${source.status}  cached=${source.cachedAt ?? "never"}  trust=${source.trust}\n`);
  }
  printCatalogEntries(overview.entries);
}

function printCreatorInfo(info: CreatorInfo): void {
  process.stdout.write(
    `Manifest: ${info.manifestFile} (schema ${info.schemaVersion})  Kinds: ${info.kinds.join(", ")}\n`,
  );
  process.stdout.write(`Extension permissions: ${info.extensionPermissions.join(", ")}\n`);
  for (const rule of info.rules) process.stdout.write(`  - ${rule}\n`);
  for (const [label, url] of Object.entries(info.links)) {
    process.stdout.write(`  ${label}: ${url}\n`);
  }
}

function printCreatorValidation(result: CreatorProjectValidation): void {
  process.stdout.write(`Creator package: ${result.entry.name} ${result.entry.version} (${result.entry.kind})\n`);
  process.stdout.write(`ID: ${result.entry.id}  Files: ${result.files.length}  Bytes: ${result.size}\n`);
  process.stdout.write(`Raw source: ${Object.values(result.entry.files ?? {}).length} pinned file URL(s)\n`);
  for (const file of result.files) process.stdout.write(`  - ${file}\n`);
}

function printCreatorTemplate(result: CreatorTemplateResult): void {
  process.stdout.write(`Template directory: ${result.directory}\n`);
  for (const file of result.files) process.stdout.write(`  - ${file}\n`);
  process.stdout.write("GitHub credentials are not required; push this project to your own repository.\n");
}

function parseCreateArgs(args: readonly string[]): CreateBackupArgs {
  const result: CreateBackupArgs = { paths: [], json: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--json") {
      result.json = true;
    } else if (arg === "--label") {
      const value = args[index + 1];
      if (!value) throw new Error("--label requires a value");
      result.label = value;
      index += 1;
    } else if (arg === "--path") {
      const value = args[index + 1];
      if (!value) throw new Error("--path requires a value");
      result.paths.push(value);
      index += 1;
    } else {
      throw new Error(`Unknown backup create option: ${arg}`);
    }
  }
  return result;
}

function parseIdAndFlags(args: readonly string[]): {
  id: string;
  json: boolean;
  confirm: boolean;
} {
  const positional: string[] = [];
  let json = false;
  let confirm = false;
  for (const arg of args) {
    if (arg === "--json") json = true;
    else if (arg === "--confirm") confirm = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  const id = positional[0];
  if (!id) throw new Error("A backup id is required");
  return { id, json, confirm };
}

function parseApplyArgs(args: readonly string[]): ApplyArgs {
  const result: ApplyArgs = { confirmed: false, json: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--confirm") {
      result.confirmed = true;
    } else if (arg === "--json") {
      result.json = true;
    } else if (arg === "--strategy") {
      const value = args[index + 1];
      if (!value) throw new Error("--strategy requires a value");
      if (value !== "managed-launcher" && value !== "shortcut-arguments") {
        throw new Error(`Unknown strategy: ${value}`);
      }
      result.strategy = value;
      index += 1;
    } else if (arg === "--webui-url") {
      const value = args[index + 1];
      if (!value) throw new Error("--webui-url requires a value");
      result.webuiUrl = value;
      index += 1;
    } else if (arg === "--shortcut") {
      const value = args[index + 1];
      if (!value) throw new Error("--shortcut requires a value");
      result.shortcutPath = value;
      index += 1;
    } else {
      throw new Error(`Unknown apply option: ${arg}`);
    }
  }
  return result;
}

function parseRemoveArgs(args: readonly string[]): RemoveArgs {
  const result: RemoveArgs = { confirmed: false, json: false };
  for (const arg of args) {
    if (arg === "--confirm") result.confirmed = true;
    else if (arg === "--json") result.json = true;
    else throw new Error(`Unknown remove option: ${arg}`);
  }
  return result;
}

function parseInstallArgs(args: readonly string[]): InstallArgs {
  const result: InstallArgs = { confirmed: false, json: false, noOverlay: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--confirm") {
      result.confirmed = true;
    } else if (arg === "--json") {
      result.json = true;
    } else if (arg === "--no-overlay") {
      result.noOverlay = true;
    } else if (arg === "--strategy") {
      const value = args[index + 1];
      if (value !== "managed-launcher" && value !== "shortcut-arguments") {
        throw new Error(`Unknown strategy: ${value ?? ""}`);
      }
      result.strategy = value;
      index += 1;
    } else if (arg === "--shortcut") {
      const value = args[index + 1];
      if (!value) throw new Error("--shortcut requires a value");
      result.shortcutPath = value;
      index += 1;
    } else if (arg === "--port") {
      result.port = parsePortValue(args[index + 1], "--port");
      index += 1;
    } else {
      throw new Error(`Unknown install option: ${arg}`);
    }
  }
  return result;
}

function parseUpdateArgs(args: readonly string[]): UpdateArgs {
  const result: UpdateArgs = { check: false, confirm: false, json: false };
  for (const arg of args) {
    if (arg === "--check") result.check = true;
    else if (arg === "--confirm") result.confirm = true;
    else if (arg === "--json") result.json = true;
    else throw new Error(`Unknown update option: ${arg}`);
  }
  if (result.check && result.confirm) {
    throw new Error("Use either --check or --confirm, not both");
  }
  return result;
}

function parsePortValue(value: string | undefined, name: string): number {
  if (!value) throw new Error(`${name} requires a value`);
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`${name} must be an integer port between 1 and 65535`);
  }
  return parsed;
}

function parseOverlayStartArgs(args: readonly string[]): OverlayStartArgs {
  const result: OverlayStartArgs = { json: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--json") {
      result.json = true;
    } else if (arg === "--port") {
      result.port = parsePortValue(args[index + 1], "--port");
      index += 1;
    } else if (arg === "--backend-port") {
      result.backendPort = parsePortValue(args[index + 1], "--backend-port");
      index += 1;
    } else if (arg === "--source") {
      const value = args[index + 1];
      if (!value) throw new Error("--source requires a value");
      result.sourceUrl = value;
      index += 1;
    } else if (arg === "--ui-build") {
      const value = args[index + 1];
      if (!value) throw new Error("--ui-build requires a value");
      result.uiBuild = value;
      index += 1;
    } else {
      throw new Error(`Unknown overlay option: ${arg}`);
    }
  }
  return result;
}

function parsePackageInstallArgs(
  args: readonly string[],
  label: string,
): PackageInstallArgs {
  const result: PackageInstallArgs = { json: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) throw new Error(`Invalid ${label} install arguments`);
    if (arg === "--json") {
      result.json = true;
    } else if (arg === "--shell-version") {
      const value = args[index + 1];
      if (!value) throw new Error("--shell-version requires a value");
      result.shellVersion = value;
      index += 1;
    } else if (arg === "--ui-build") {
      const value = args[index + 1];
      if (!value) throw new Error("--ui-build requires a value");
      result.uiBuild = value;
      index += 1;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown ${label} install option: ${arg}`);
    } else if (result.source === undefined) {
      result.source = arg;
    } else {
      throw new Error(`Unexpected ${label} install argument: ${arg}`);
    }
  }
  if (!result.source) throw new Error(`A ${label.replace(/s$/, "")} source directory is required`);
  return result;
}

function parsePackageIdArgs(
  args: readonly string[],
  label: string,
): PackageIdArgs {
  const result: PackageIdArgs = { json: false, confirm: false };
  for (const arg of args) {
    if (arg === "--json") result.json = true;
    else if (arg === "--confirm") result.confirm = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown ${label} option: ${arg}`);
    else if (result.id === undefined) result.id = arg;
    else throw new Error(`Unexpected ${label} argument: ${arg}`);
  }
  if (!result.id) throw new Error(`A ${label.replace(/s$/, "")} id is required`);
  return result;
}

function parseBoundedInteger(value: string, label: string, minimum: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}`);
  }
  return parsed;
}

function parseMarketplaceArgs(
  args: readonly string[],
  allowed: ReadonlySet<string>,
): MarketplaceArgs {
  const result: MarketplaceArgs = {
    positionals: [],
    check: false,
    confirm: false,
    force: false,
    json: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (!arg.startsWith("--")) {
      result.positionals.push(arg);
      continue;
    }
    if (!allowed.has(arg)) throw new Error(`Unknown marketplace option: ${arg}`);
    if (arg === "--json") result.json = true;
    else if (arg === "--confirm") result.confirm = true;
    else if (arg === "--check") result.check = true;
    else if (arg === "--force") result.force = true;
    else {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      index += 1;
      if (arg === "--kind") {
        if (value !== "theme" && value !== "extension") {
          throw new Error(`Unknown package kind: ${value}`);
        }
        result.kind = value;
      } else if (arg === "--scope") {
        if (value !== "all" && value !== "local" && value !== "remote") {
          throw new Error(`Unknown catalog scope: ${value}`);
        }
        result.scope = value;
      } else if (arg === "--source") {
        result.source = value;
      } else if (arg === "--version") {
        result.version = value;
      } else if (arg === "--shell-version") {
        result.shellVersion = value;
      } else if (arg === "--ui-build") {
        result.uiBuild = value;
      } else if (arg === "--trust") {
        if (value !== "community" && value !== "verified") {
          throw new Error(`Unknown source trust: ${value}`);
        }
        result.trust = value;
      } else if (arg === "--key-id") {
        result.keyId = value;
      } else if (arg === "--public-key") {
        result.publicKey = value;
      } else if (arg === "--public-keys") {
        result.publicKeys = value;
      } else if (arg === "--label") {
        result.label = value;
      } else if (arg === "--homepage") {
        result.homepage = value;
      } else if (arg === "--min-signatures") {
        result.minSignatures = parseBoundedInteger(value, "--min-signatures", 1, 8);
      } else if (arg === "--priority") {
        result.priority = parseBoundedInteger(value, "--priority", -1000, 1000);
      } else if (arg === "--raw-base") {
        result.rawBase = value;
      } else if (arg === "--id") {
        result.id = value;
      } else if (arg === "--name") {
        result.name = value;
      } else if (arg === "--author") {
        result.author = value;
      } else if (arg === "--author-url") {
        result.authorUrl = value;
      } else if (arg === "--repository") {
        result.repository = value;
      }
    }
  }
  return result;
}

function marketplaceContext(parsed: MarketplaceArgs): {
  shellVersion?: string | null;
  uiBuild?: string | null;
} | undefined {
  if (parsed.shellVersion === undefined && parsed.uiBuild === undefined) return undefined;
  return {
    ...(parsed.shellVersion !== undefined ? { shellVersion: parsed.shellVersion } : {}),
    ...(parsed.uiBuild !== undefined ? { uiBuild: parsed.uiBuild } : {}),
  };
}

/** Detects the served WebUI/Shell version from the same source used by the overlay. */
async function detectShellForCli() {
  const detection = await detectStremioInstallation();
  return detectShellRuntime({
    ...(detection.installation?.shellSourceUrl
      ? { sourceUrl: detection.installation.shellSourceUrl }
      : {}),
  });
}

async function resolvePublicKey(value: string): Promise<string> {
  if (value.startsWith("@")) return readFile(value.slice(1), "utf8");
  return value.replace(/\\n/g, "\n");
}

async function resolvePublicKeys(value: string): Promise<Record<string, string>> {
  const text = value.startsWith("@") ? await readFile(value.slice(1), "utf8") : value;
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("--public-keys must be a JSON object of key id -> PEM public key");
  }
  const result: Record<string, string> = {};
  for (const [keyId, key] of Object.entries(parsed)) {
    if (typeof key !== "string") throw new Error(`--public-keys['${keyId}'] must be a string`);
    result[keyId] = key.replace(/\\n/g, "\n");
  }
  return result;
}

async function handleDetect(rest: readonly string[]): Promise<number> {
  const asJson = rest.includes("--json");
  const result = await detectStremioInstallation();
  if (asJson) {
    printJson(result);
  } else {
    printDetection(result);
  }
  return result.status === "found" ? 0 : 1;
}

async function handleBackup(args: readonly string[]): Promise<number> {
  const [subcommand, ...rest] = args;
  if (!subcommand) {
    printHelp();
    return 2;
  }

  if (subcommand === "create") {
    const parsed = parseCreateArgs(rest);
    const detection = await detectStremioInstallation();
    const installation = detection.status === "found" ? detection.installation : undefined;
    const targets = parsed.paths.length > 0 ? parsed.paths : undefined;
    const options = {
      ...(targets ? { targets } : {}),
      ...(parsed.label ? { label: parsed.label } : {}),
      stremioVersion: installation?.version ?? null,
      installationId: installation?.installationId ?? null,
    };
    const result = await createBackup(options);
    return emitOperation(result, parsed.json, printBackupManifest);
  }

  if (subcommand === "list") {
    const asJson = rest.includes("--json");
    const summaries = await listBackups();
    if (asJson) printJson(summaries);
    else printBackupSummaries(summaries);
    return 0;
  }

  if (subcommand === "verify") {
    const { id, json } = parseIdAndFlags(rest);
    const result = await verifyBackup(id);
    if (json) {
      printJson(result);
    } else {
      printVerification(result);
    }
    return result.valid ? 0 : 1;
  }

  if (subcommand === "restore") {
    const { id, json, confirm } = parseIdAndFlags(rest);
    const result = await restoreBackup(id, { confirmed: confirm });
    return emitOperation(result, json, printRestoreReport);
  }

  process.stdout.write(`Unknown backup subcommand: ${subcommand}\n\n`);
  printHelp();
  return 2;
}

async function handleApply(rest: readonly string[]): Promise<number> {
  const parsed = parseApplyArgs(rest);
  if (!parsed.strategy) throw new Error("--strategy is required");
  if (!parsed.webuiUrl) throw new Error("--webui-url is required");
  if (parsed.strategy === "shortcut-arguments" && !parsed.shortcutPath) {
    throw new Error("--shortcut is required for the shortcut-arguments strategy");
  }

  const detection = await detectStremioInstallation();
  if (detection.status !== "found" || !detection.installation) {
    throw new Error(detection.message);
  }

  const result = await applyPatch({
    strategyId: parsed.strategy,
    installation: detection.installation,
    webuiUrl: parsed.webuiUrl,
    confirmed: parsed.confirmed,
    ...(parsed.shortcutPath ? { shortcutPath: parsed.shortcutPath } : {}),
  });
  return emitOperation(result, parsed.json, printApplyResult);
}

async function handleRemove(rest: readonly string[]): Promise<number> {
  const parsed = parseRemoveArgs(rest);
  const result = await removePatch({ confirmed: parsed.confirmed });
  return emitOperation(result, parsed.json, printRemoveResult);
}

async function handleInstall(rest: readonly string[]): Promise<number> {
  const parsed = parseInstallArgs(rest);
  if (!parsed.confirmed) {
    return emitOperation(
      fail("cancelled", "StremioX install requires --confirm"),
      parsed.json,
    );
  }

  const detection = await detectStremioInstallation();
  if (detection.status !== "found" || !detection.installation) {
    return emitOperation(
      fail("incompatible", detection.message),
      parsed.json,
    );
  }

  let strategy = parsed.strategy;
  let shortcutPath = parsed.shortcutPath;
  if (!strategy) {
    if (!shortcutPath) {
      for (const candidate of defaultShortcutPaths(process.env)) {
        if (await isFile(candidate)) {
          shortcutPath = candidate;
          break;
        }
      }
    }
    strategy = shortcutPath ? "shortcut-arguments" : "managed-launcher";
  }

  const port = parsed.port ?? DEFAULT_OVERLAY_PORT;
  const applied = await applyPatch({
    strategyId: strategy,
    installation: detection.installation,
    webuiUrl: `http://127.0.0.1:${port}/`,
    confirmed: true,
    ...(shortcutPath ? { shortcutPath } : {}),
  });
  if (applied.status !== "ok" || !applied.data) {
    return emitOperation(applied, parsed.json, printApplyResult);
  }

  let overlay: OverlayStateFile | undefined;
  if (!parsed.noOverlay) {
    const entryPath = fileURLToPath(import.meta.url);
    const started = await startOverlayDaemon({
      env: process.env,
      entryPath,
      entryIsTs: entryPath.endsWith(".ts"),
      port,
      backendPort: null,
      sourceUrl: DEFAULT_SOURCE_URL,
      uiBuild: DEFAULT_UI_BUILD,
    });
    if (started.status !== "ok" || !started.data) {
      await removePatch({ confirmed: true });
      return emitOperation(
        fail("error", `Overlay failed: ${started.message}. The patch was rolled back.`),
        parsed.json,
      );
    }
    overlay = started.data;
  }

  return emitOperation(
    ok(
      { plan: applied.data.plan, backupIds: applied.data.backupIds, ...(overlay ? { overlay } : {}) },
      "StremioX installed",
    ),
    parsed.json,
    printInstallResult,
  );
}

async function handleUninstall(rest: readonly string[]): Promise<number> {
  const parsed = parseRemoveArgs(rest);
  const removed = await removePatch({ confirmed: parsed.confirmed });
  if (removed.status !== "ok" || !removed.data) {
    return emitOperation(removed, parsed.json, printRemoveResult);
  }
  const stopped = await stopOverlayDaemon();
  return emitOperation(
    ok(
      { ...removed.data, overlayStopped: stopped.status === "ok" },
      "StremioX customization removed",
    ),
    parsed.json,
    printUninstallResult,
  );
}

function compareVersions(left: string, right: string): number {
  const parts = (value: string): number[] =>
    value
      .replace(/^v/, "")
      .split(".")
      .map((part) => Number(part.replace(/[^0-9].*$/, "")) || 0);
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

async function fetchBytes(url: string): Promise<Buffer> {
  if (url.startsWith("file://")) return readFile(fileURLToPath(url));
  if (!url.startsWith("data:") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    try {
      return await readFile(path.resolve(url));
    } catch {
      // Not a local path; fall through to fetch.
    }
  }
  const response = await fetch(url, {
    headers: { "User-Agent": "stremiox-cli" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

function parseSha256Sidecar(text: string, expectedName: string): string {
  const line = text.trim().split(/\r?\n/)[0] ?? "";
  const parts = line.split(/\s+/);
  if (parts.length < 2 || !/^[a-f0-9]{64}$/i.test(parts[0] ?? "")) {
    throw new Error("Release checksum sidecar is malformed");
  }
  const name = path.basename(parts.slice(1).join(" "));
  if (name !== expectedName) {
    throw new Error(`Release checksum names '${name}' but expected '${expectedName}'`);
  }
  return (parts[0] ?? "").toLowerCase();
}

async function findInstallDirectory(): Promise<string | undefined> {
  const explicit = process.env.STREMIOX_INSTALL_DIR;
  if (explicit) return path.resolve(explicit);
  let current = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (
      (await isFile(path.join(current, "stremiox.mjs"))) &&
      (await isFile(path.join(current, "install.ps1")))
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

async function readInstallMetadata(installDir: string): Promise<Record<string, unknown>> {
  try {
    const raw = await readFile(path.join(installDir, "install.json"), "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parsed;
  } catch {
    return {};
  }
}

interface InstallerResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runInstaller(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<InstallerResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { env, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const append = (current: string, chunk: Buffer): string =>
      `${current}${chunk.toString("utf8")}`.slice(-32768);
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = append(stdout, chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = append(stderr, chunk);
    });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function resolveUpdateAssets(
  payload: { assets?: unknown },
  latestVersion: string,
): { archiveUrl: string; checksumUrl: string } {
  const archiveOverride = process.env.STREMIOX_UPDATE_ASSET_URL;
  const checksumOverride = process.env.STREMIOX_UPDATE_CHECKSUM_URL;
  if (archiveOverride || checksumOverride) {
    if (!archiveOverride || !checksumOverride) {
      throw new Error("Both STREMIOX_UPDATE_ASSET_URL and STREMIOX_UPDATE_CHECKSUM_URL are required");
    }
    return { archiveUrl: archiveOverride, checksumUrl: checksumOverride };
  }
  const expectedName = `stremiox-${latestVersion}-windows-x64.zip`;
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const asset = assets.find((item) =>
    typeof item === "object" && item !== null &&
    (item as { name?: unknown }).name === expectedName,
  ) as { browser_download_url?: unknown } | undefined;
  const checksum = assets.find((item) =>
    typeof item === "object" && item !== null &&
    (item as { name?: unknown }).name === `${expectedName}.sha256`,
  ) as { browser_download_url?: unknown } | undefined;
  if (!asset || typeof asset.browser_download_url !== "string") {
    throw new Error(`Release does not contain ${expectedName}`);
  }
  if (!checksum || typeof checksum.browser_download_url !== "string") {
    throw new Error(`Release does not contain ${expectedName}.sha256`);
  }
  return { archiveUrl: asset.browser_download_url, checksumUrl: checksum.browser_download_url };
}

interface ReleasePayload {
  tag_name?: unknown;
  name?: unknown;
  assets?: unknown;
}

async function fetchReleasePayload(): Promise<ReleasePayload> {
  const url =
    process.env.STREMIOX_VERSION_URL ??
    "https://api.github.com/repos/Zxldrok/StremioX/releases/latest";
  return JSON.parse((await fetchBytes(url)).toString("utf8")) as ReleasePayload;
}

function releaseVersion(payload: ReleasePayload): string {
  const raw =
    typeof payload.tag_name === "string"
      ? payload.tag_name
      : typeof payload.name === "string"
        ? payload.name
        : "";
  const version = raw.replace(/^v/, "").trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error("Release response did not contain a stable semantic version");
  }
  return version;
}

function parseDoctorArgs(args: readonly string[]): DoctorArgs {
  return { offline: args.includes("--offline"), json: args.includes("--json") };
}

async function handleDoctor(rest: readonly string[]): Promise<number> {
  const parsed = parseDoctorArgs(rest);
  const { offline, json } = parsed;
  let latestVersion: string | undefined;
  let latestVersionError: string | undefined;
  let overlay: Awaited<ReturnType<typeof getOverlayStatus>>["data"] | null = null;

  if (!offline) {
    try {
      latestVersion = releaseVersion(await fetchReleasePayload());
    } catch (error) {
      latestVersionError = error instanceof Error ? error.message : String(error);
    }
  }
  try {
    const status = await getOverlayStatus();
    overlay = status.status === "ok" && status.data ? status.data : null;
  } catch {
    overlay = null;
  }

  const report = await collectDoctorReport({
    offline,
    ...(latestVersion === undefined ? {} : { latestVersion }),
    ...(latestVersionError === undefined ? {} : { latestVersionError }),
    overlay: overlay
      ? {
          status: "running",
          host: overlay.host,
          port: overlay.port,
          activeBackendPort: overlay.activeBackendPort,
          source: "live",
        }
      : null,
  });
  return emitOperation(ok(report, `Doctor completed with ${report.status}`), json, printDoctorReport);
}

async function handleUpdate(rest: readonly string[]): Promise<number> {
  const parsed = parseUpdateArgs(rest);
  try {
    const payload = await fetchReleasePayload();
    const latestVersion = releaseVersion(payload);

    const result: UpdateCheckResult = {
      currentVersion: CLI_VERSION,
      latestVersion,
      updateAvailable: compareVersions(latestVersion, CLI_VERSION) > 0,
      checkOnly: parsed.check,
      applied: false,
      appliedVersion: null,
      installer: null,
    };
    if (parsed.check || !result.updateAvailable) {
      return emitOperation(
        ok(result, result.updateAvailable ? "Update available" : "StremioX is up to date"),
        parsed.json,
        printUpdateResult,
      );
    }
    if (!parsed.confirm) {
      return emitOperation(
        ok(result, "Use 'stremiox update --confirm' to download and apply this update"),
        parsed.json,
        printUpdateResult,
      );
    }

    const installDir = await findInstallDirectory();
    if (!installDir) {
      throw new Error("Could not locate the StremioX installation directory");
    }
    const installer = process.env.STREMIOX_UPDATE_INSTALLER ?? path.join(installDir, "install.ps1");
    if (!(await isFile(installer))) {
      throw new Error(`Installer is missing: ${installer}`);
    }
    const { archiveUrl, checksumUrl } = resolveUpdateAssets(payload, latestVersion);
    const archiveName = `stremiox-${latestVersion}-windows-x64.zip`;
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "stremiox-update-"));
    try {
      const [archiveBytes, checksumBytes] = await Promise.all([
        fetchBytes(archiveUrl),
        fetchBytes(checksumUrl),
      ]);
      const expected = parseSha256Sidecar(checksumBytes.toString("utf8"), archiveName);
      const actual = createHash("sha256").update(archiveBytes).digest("hex");
      if (actual !== expected) throw new Error("Downloaded update failed SHA-256 verification");

      const archivePath = path.join(tempDir, archiveName);
      await writeFile(archivePath, archiveBytes);
      await writeFile(`${archivePath}.sha256`, `${expected}  ${archiveName}\n`);

      const metadata = await readInstallMetadata(installDir);
      const binDir = typeof metadata.binDir === "string" && metadata.binDir
        ? metadata.binDir
        : path.join(installDir, "bin");
      const powershell = process.env.STREMIOX_UPDATE_POWERSHELL ?? "powershell.exe";
      const installerArgs = [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        installer,
        "-Version",
        latestVersion,
        "-InstallDir",
        installDir,
        "-BinDir",
        binDir,
        "-ReleaseZip",
        archivePath,
        "-Force",
        "-SkipPath",
        "-SkipStremioDetection",
        "-SkipApply",
      ];
      const installed = await runInstaller(powershell, installerArgs, {
        ...process.env,
        STREMIOX_RELEASE_ZIP: archivePath,
        STREMIOX_RELEASE_ZIP_URL: "",
        STREMIOX_SKIP_PATH: "1",
        STREMIOX_SKIP_STREMIO_DETECTION: "1",
        STREMIOX_SKIP_APPLY: "1",
        STREMIOX_FORCE_NODE_BOOTSTRAP: "",
      });
      if (installed.code !== 0) {
        const detail = installed.stderr.trim() || installed.stdout.trim() || `exit ${installed.code}`;
        throw new Error(`Installer failed: ${detail}`);
      }
      return emitOperation(
        ok(
          { ...result, applied: true, appliedVersion: latestVersion, installer },
          `StremioX updated to ${latestVersion}`,
        ),
        parsed.json,
        printUpdateResult,
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(
        () => undefined,
      );
    }
  } catch (error) {
    return emitOperation(
      fail("error", `Update failed: ${error instanceof Error ? error.message : String(error)}`),
      parsed.json,
    );
  }
}

async function handleStatus(rest: readonly string[]): Promise<number> {
  const plan = await readActivePatch();
  printStatus(plan, rest.includes("--json"));
  return 0;
}

function envPort(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || raw.length === 0) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
}

async function serveOverlay(): Promise<number> {
  const backendRaw = process.env.STREMIOX_OVERLAY_BACKEND_PORT ?? "";
  const backendPort =
    backendRaw.length > 0 && Number.isInteger(Number(backendRaw))
      ? Number(backendRaw)
      : null;
  const uiBuild = process.env.STREMIOX_OVERLAY_UI_BUILD ?? DEFAULT_UI_BUILD;
  const shellRuntime = await detectShellForCli();
  if (shellRuntime.shellVersion) {
    if (shellRuntime.uiBuild && shellRuntime.uiBuild !== uiBuild) {
      process.stderr.write(
        `Overlay UI build ${uiBuild} differs from detected shell build ${shellRuntime.uiBuild}\n`,
      );
    }
    const context = await writeThemeContext({
      shellVersion: shellRuntime.shellVersion,
      uiBuild,
    });
    if (context.status !== "ok") {
      process.stderr.write(`Theme compatibility context was not updated: ${context.message}\n`);
    }
    const extensionContext = await writeExtensionContext({
      shellVersion: shellRuntime.shellVersion,
      uiBuild,
    });
    if (extensionContext.status !== "ok") {
      process.stderr.write(
        `Extension compatibility context was not updated: ${extensionContext.message}\n`,
      );
    }
  } else {
    process.stderr.write(`${shellRuntime.message}\n`);
  }
  const handle = createOverlayServer({
    host: "127.0.0.1",
    port: envPort("STREMIOX_OVERLAY_PORT", DEFAULT_OVERLAY_PORT),
    sourceUrl: process.env.STREMIOX_OVERLAY_SOURCE ?? DEFAULT_SOURCE_URL,
    uiBuild,
    backendPort,
    env: process.env,
    ...(process.env.STREMIOX_OVERLAY_TOKEN ? { token: process.env.STREMIOX_OVERLAY_TOKEN } : {}),
    showBadge: process.env.STREMIOX_OVERLAY_BADGE !== "0",
  });

  await new Promise<void>((resolve, reject) => {
    handle.server.once("error", reject);
    handle.server.listen(
      envPort("STREMIOX_OVERLAY_PORT", DEFAULT_OVERLAY_PORT),
      "127.0.0.1",
      resolve,
    );
  });

  process.stdout.write(`${JSON.stringify(handle.getState(), null, 2)}\n`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void handle.stop().then(() => process.exit(0));
    });
  }
  return 0;
}

async function handleOverlay(args: readonly string[]): Promise<number> {
  const [subcommand, ...rest] = args;
  if (!subcommand) {
    printHelp();
    return 2;
  }

  if (subcommand === "serve") return serveOverlay();

  if (subcommand === "start") {
    const parsed = parseOverlayStartArgs(rest);
    const running =
      (await isWindowsProcessRunning("stremio.exe")) ||
      (await isWindowsProcessRunning("stremio-runtime.exe"));
    if (running) {
      return emitOperation(
        fail("cancelled", "Close Stremio before starting the overlay"),
        parsed.json,
      );
    }

    const entryPath = fileURLToPath(import.meta.url);
    const result = await startOverlayDaemon({
      env: process.env,
      entryPath,
      entryIsTs: entryPath.endsWith(".ts"),
      port: parsed.port ?? DEFAULT_OVERLAY_PORT,
      backendPort: parsed.backendPort === undefined ? null : parsed.backendPort,
      sourceUrl: parsed.sourceUrl ?? DEFAULT_SOURCE_URL,
      uiBuild: parsed.uiBuild ?? DEFAULT_UI_BUILD,
    });
    return emitOperation(result, parsed.json, printOverlayStateFile);
  }

  if (subcommand === "status") {
    const result = await getOverlayStatus();
    return emitOperation(result, rest.includes("--json"), printOverlayRuntimeState);
  }

  if (subcommand === "stop") {
    const result = await stopOverlayDaemon();
    return emitOperation(result, rest.includes("--json"), (data) => {
      process.stdout.write(`Stopped: ${data.stopped}\n`);
    });
  }

  process.stdout.write(`Unknown overlay subcommand: ${subcommand}\n\n`);
  printHelp();
  return 2;
}

async function handleThemes(args: readonly string[]): Promise<number> {
  const [subcommand, ...rest] = args;
  if (!subcommand) {
    printHelp();
    return 2;
  }

  if (subcommand === "list") {
    const themes = await listThemes();
    if (rest.includes("--json")) printJson(themes);
    else printThemeSummaries(themes);
    return 0;
  }

  if (subcommand === "install") {
    const parsed = parsePackageInstallArgs(rest, "themes");
    const runtime = parsed.shellVersion === undefined ? await detectShellForCli() : undefined;
    const shellVersion = parsed.shellVersion ?? runtime?.shellVersion ?? null;
    if (!shellVersion) {
      return emitOperation(
        fail(
          "incompatible",
          parsed.shellVersion
            ? `Invalid theme shell version: ${parsed.shellVersion}`
            : runtime?.message ?? "Stremio shell version could not be detected",
        ),
        parsed.json,
      );
    }
    const result = await installTheme({
      source: parsed.source ?? "",
      compatibility: {
        shellVersion,
        uiBuild: parsed.uiBuild ?? runtime?.uiBuild ?? DEFAULT_UI_BUILD,
      },
    });
    return emitOperation(result, parsed.json, printThemeInstallResult);
  }

  if (subcommand === "enable") {
    const parsed = parsePackageIdArgs(rest, "themes");
    const result = await enableTheme(parsed.id ?? "");
    return emitOperation(result, parsed.json, printThemeStateResult);
  }

  if (subcommand === "disable") {
    const parsed = parsePackageIdArgs(rest, "themes");
    const result = await disableTheme(parsed.id ?? "");
    return emitOperation(result, parsed.json, printThemeStateResult);
  }

  if (subcommand === "uninstall") {
    const parsed = parsePackageIdArgs(rest, "themes");
    if (!parsed.confirm) {
      return emitOperation(
        fail("cancelled", "Theme uninstall requires --confirm"),
        parsed.json,
      );
    }
    const result = await uninstallTheme(parsed.id ?? "");
    return emitOperation(result, parsed.json, printThemeUninstallResult);
  }

  process.stdout.write(`Unknown themes subcommand: ${subcommand}\n\n`);
  printHelp();
  return 2;
}

async function handleExtensions(args: readonly string[]): Promise<number> {
  const [subcommand, ...rest] = args;
  if (!subcommand) {
    printHelp();
    return 2;
  }

  if (subcommand === "list") {
    const extensions = await listExtensions();
    if (rest.includes("--json")) printJson(extensions);
    else printExtensionSummaries(extensions);
    return 0;
  }

  if (subcommand === "install") {
    const parsed = parsePackageInstallArgs(rest, "extensions");
    const runtime = parsed.shellVersion === undefined ? await detectShellForCli() : undefined;
    const shellVersion = parsed.shellVersion ?? runtime?.shellVersion ?? null;
    if (!shellVersion) {
      return emitOperation(
        fail(
          "incompatible",
          parsed.shellVersion
            ? `Invalid extension shell version: ${parsed.shellVersion}`
            : runtime?.message ?? "Stremio shell version could not be detected",
        ),
        parsed.json,
      );
    }
    const result = await installExtension({
      source: parsed.source ?? "",
      compatibility: {
        shellVersion,
        uiBuild: parsed.uiBuild ?? runtime?.uiBuild ?? DEFAULT_UI_BUILD,
      },
    });
    return emitOperation(result, parsed.json, printExtensionInstallResult);
  }

  if (subcommand === "enable") {
    const parsed = parsePackageIdArgs(rest, "extensions");
    const result = await enableExtension(parsed.id ?? "");
    return emitOperation(result, parsed.json, printExtensionStateResult);
  }

  if (subcommand === "disable") {
    const parsed = parsePackageIdArgs(rest, "extensions");
    const result = await disableExtension(parsed.id ?? "");
    return emitOperation(result, parsed.json, printExtensionStateResult);
  }

  if (subcommand === "uninstall") {
    const parsed = parsePackageIdArgs(rest, "extensions");
    if (!parsed.confirm) {
      return emitOperation(
        fail("cancelled", "Extension uninstall requires --confirm"),
        parsed.json,
      );
    }
    const result = await uninstallExtension(parsed.id ?? "");
    return emitOperation(result, parsed.json, printExtensionUninstallResult);
  }

  process.stdout.write(`Unknown extensions subcommand: ${subcommand}\n\n`);
  printHelp();
  return 2;
}

async function handleMarketplace(args: readonly string[]): Promise<number> {
  const [subcommand, ...rest] = args;
  if (!subcommand) {
    printHelp();
    return 2;
  }

  if (subcommand === "browse") {
    const parsed = parseMarketplaceArgs(
      rest,
      new Set(["--kind", "--scope", "--source", "--json"]),
    );
    const result = await browseCatalog({
      ...(parsed.kind === undefined ? {} : { kind: parsed.kind }),
      ...(parsed.scope === undefined ? {} : { scope: parsed.scope }),
      ...(parsed.source === undefined ? {} : { source: parsed.source }),
    });
    return emitOperation(result, parsed.json, printCatalogEntries);
  }

  if (subcommand === "show") {
    const parsed = parseMarketplaceArgs(rest, new Set(["--scope", "--source", "--json"]));
    const id = parsed.positionals[0];
    if (!id) throw new Error("A catalog package id is required");
    const result = await showPackage(id, {
      ...(parsed.scope === undefined ? {} : { scope: parsed.scope }),
      ...(parsed.source === undefined ? {} : { source: parsed.source }),
    });
    return emitOperation(result, parsed.json, printShowResult);
  }

  if (subcommand === "overview") {
    const parsed = parseMarketplaceArgs(rest, new Set(["--scope", "--source", "--json"]));
    const result = await getMarketplaceOverview({
      ...(parsed.scope === undefined ? {} : { scope: parsed.scope }),
      ...(parsed.source === undefined ? {} : { source: parsed.source }),
    });
    return emitOperation(result, parsed.json, printMarketplaceOverview);
  }

  if (subcommand === "install") {
    const parsed = parseMarketplaceArgs(
      rest,
      new Set(["--version", "--source", "--confirm", "--shell-version", "--ui-build", "--json"]),
    );
    const id = parsed.positionals[0];
    if (!id) throw new Error("A catalog package id is required");
    const compatibility = marketplaceContext(parsed);
    const result = await installFromCatalog(id, {
      confirmed: parsed.confirm,
      ...(parsed.version !== undefined ? { version: parsed.version } : {}),
      ...(parsed.source !== undefined ? { source: parsed.source } : {}),
      ...(compatibility !== undefined ? { compatibility } : {}),
    });
    return emitOperation(result, parsed.json, printMarketplaceInstallResult);
  }

  if (subcommand === "update") {
    const parsed = parseMarketplaceArgs(
      rest,
      new Set(["--check", "--version", "--source", "--confirm", "--shell-version", "--ui-build", "--json"]),
    );
    const id = parsed.positionals[0];
    if (!id) throw new Error("A catalog package id is required");
    const compatibility = marketplaceContext(parsed);
    const result = await updateFromCatalog(id, {
      checkOnly: parsed.check,
      confirmed: parsed.confirm,
      ...(parsed.version !== undefined ? { version: parsed.version } : {}),
      ...(parsed.source !== undefined ? { source: parsed.source } : {}),
      ...(compatibility !== undefined ? { compatibility } : {}),
    });
    return emitOperation(result, parsed.json, printMarketplaceUpdateResult);
  }

  if (subcommand === "remove") {
    const parsed = parseMarketplaceArgs(rest, new Set(["--confirm", "--json"]));
    const id = parsed.positionals[0];
    if (!id) throw new Error("A catalog package id is required");
    const result = await removeFromCatalog(id, { confirmed: parsed.confirm });
    return emitOperation(result, parsed.json, printMarketplaceRemoveResult);
  }

  if (subcommand === "publish") {
    const [action, ...publishArgs] = rest;
    if (!action) {
      printHelp();
      return 2;
    }

    if (action === "info") {
      const parsed = parseMarketplaceArgs(publishArgs, new Set(["--json"]));
      return emitOperation(
        ok(getCreatorInfo(), "Creator requirements loaded"),
        parsed.json,
        printCreatorInfo,
      );
    }

    if (action === "validate") {
      const parsed = parseMarketplaceArgs(publishArgs, new Set(["--raw-base", "--json"]));
      if (parsed.rawBase === undefined) {
        throw new Error("publish validate requires --raw-base <url>");
      }
      try {
        const result = await validateCreatorProject(parsed.positionals[0] ?? ".", {
          rawBaseUrl: parsed.rawBase,
        });
        return emitOperation(
          ok({
            manifest: result.manifest,
            entry: result.entry,
            size: result.size,
            files: result.files,
          }, `${result.files.length} creator file(s) validated`),
          parsed.json,
          printCreatorValidation,
        );
      } catch (error) {
        return emitOperation(
          fail("error", `Creator project is invalid: ${error instanceof Error ? error.message : String(error)}`),
          parsed.json,
        );
      }
    }

    if (action === "template") {
      const parsed = parseMarketplaceArgs(publishArgs, new Set([
        "--kind", "--id", "--name", "--author", "--author-url", "--repository", "--force", "--json",
      ]));
      const directory = parsed.positionals[0];
      if (!directory) throw new Error("publish template requires a destination directory");
      if (parsed.kind === undefined) throw new Error("publish template requires --kind <theme|extension>");
      if (parsed.id === undefined || parsed.name === undefined || parsed.author === undefined ||
          parsed.authorUrl === undefined || parsed.repository === undefined) {
        throw new Error(
          "publish template requires --id, --name, --author, --author-url and --repository",
        );
      }
      try {
        const result = await writeCreatorTemplate(directory, {
          kind: parsed.kind,
          id: parsed.id,
          name: parsed.name,
          author: parsed.author,
          authorUrl: parsed.authorUrl,
          repository: parsed.repository,
          ...(parsed.force ? { overwrite: true } : {}),
        });
        return emitOperation(
          ok({
            directory: result.directory,
            files: result.files,
          }, `Creator template written to ${result.directory}`),
          parsed.json,
          printCreatorTemplate,
        );
      } catch (error) {
        return emitOperation(
          fail("error", `Creator template was not written: ${error instanceof Error ? error.message : String(error)}`),
          parsed.json,
        );
      }
    }

    process.stdout.write(`Unknown marketplace publish action: ${action}\n\n`);
    printHelp();
    return 2;
  }

  if (subcommand === "sources") {
    const [action, ...sourceArgs] = rest;
    if (!action) {
      printHelp();
      return 2;
    }
    if (action === "paths") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set(["--json"]));
      const paths = getMarketplaceStoragePaths();
      const [sources, snapshots, packages] = await Promise.all([
        listSources(),
        loadSnapshots().catch(() => ({ snapshots: [] })),
        browseCatalog({ scope: "all" }).catch(() => ({ status: "error", data: [] as MarketplaceEntry[] })),
      ]);
      const result = ok<SourcesPathsResult>({
        paths,
        counts: {
          sources: sources.status === "ok" ? sources.data?.length ?? 0 : 0,
          snapshots: snapshots.snapshots.length,
          packages: packages.status === "ok" ? packages.data?.length ?? 0 : 0,
        },
      }, `Marketplace storage: ${paths.sources}`);
      return emitOperation(result, parsed.json, printSourcesPaths);
    }
    if (action === "list") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set(["--json"]));
      const result = await listSources();
      return emitOperation(result, parsed.json, printSources);
    }
    if (action === "add-default") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set(["--confirm", "--json"]));
      const result = await addDefaultSources({ confirmed: parsed.confirm });
      return emitOperation(result, parsed.json, printSources);
    }
    if (action === "add") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set([
        "--confirm",
        "--key-id",
        "--public-key",
        "--public-keys",
        "--trust",
        "--min-signatures",
        "--priority",
        "--label",
        "--homepage",
        "--json",
      ]));
      const [name, url] = parsed.positionals;
      if (!name || !url) throw new Error("sources add requires <name> <url>");
      const publicKey = parsed.publicKey === undefined
        ? undefined
        : await resolvePublicKey(parsed.publicKey);
      const publicKeys = parsed.publicKeys === undefined
        ? undefined
        : await resolvePublicKeys(parsed.publicKeys);
      const result = await addSource(name, url, {
        confirmed: parsed.confirm,
        ...(parsed.keyId === undefined ? {} : { keyId: parsed.keyId }),
        ...(publicKey === undefined ? {} : { publicKey }),
        ...(publicKeys === undefined ? {} : { publicKeys }),
        ...(parsed.trust === undefined ? {} : { trust: parsed.trust }),
        ...(parsed.minSignatures === undefined ? {} : { minSignatures: parsed.minSignatures }),
        ...(parsed.priority === undefined ? {} : { priority: parsed.priority }),
        ...(parsed.label === undefined ? {} : { label: parsed.label }),
        ...(parsed.homepage === undefined ? {} : { homepage: parsed.homepage }),
      });
      return emitOperation(result, parsed.json, printSource);
    }
    if (action === "remove") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set(["--confirm", "--json"]));
      const name = parsed.positionals[0];
      if (!name) throw new Error("sources remove requires <name>");
      const result = await removeSource(name, { confirmed: parsed.confirm });
      return emitOperation(result, parsed.json, printSource);
    }
    if (action === "refresh") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set(["--json"]));
      const result = await refreshSources();
      return emitOperation(result, parsed.json, printSourcesRefresh);
    }
    if (action === "audit") {
      const parsed = parseMarketplaceArgs(sourceArgs, new Set(["--json"]));
      const result = await auditSources();
      return emitOperation(result, parsed.json, printSourcesAudit);
    }
    process.stdout.write(`Unknown marketplace sources action: ${action}\n\n`);
    printHelp();
    return 2;
  }

  process.stdout.write(`Unknown marketplace subcommand: ${subcommand}\n\n`);
  printHelp();
  return 2;
}

function handleCompletion(args: readonly string[]): number {
  const [shell, ...rest] = args;
  if (shell === undefined || shell === "--help" || shell === "-h") {
    process.stdout.write(
      "StremioX completion\n\nUsage:\n" +
      "  stremiox completion powershell   Print a static PowerShell completer to stdout\n" +
      "  stremiox completion pwsh         Alias for powershell\n\n" +
      "The generated script is offline: it does not modify $PROFILE, read StremioX state or contact a URL.\n",
    );
    return 0;
  }
  if (shell !== "powershell" && shell !== "pwsh") {
    process.stdout.write(`Unsupported completion shell: ${shell}. Available: powershell, pwsh.\n`);
    return 2;
  }
  if (rest.length > 0) {
    process.stdout.write(`Unexpected completion arguments: ${rest.join(" ")}\n`);
    return 2;
  }
  process.stdout.write(powershellCompletionScript());
  return 0;
}

async function run(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;

  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    printHelp();
    return 0;
  }

  if (command === "--version" || command === "-V" || command === "version") {
    process.stdout.write(`${CLI_VERSION}\n`);
    return 0;
  }

  if (command === "detect") return handleDetect(rest);
  if (command === "backup") return handleBackup(rest);
  if (command === "apply") return handleApply(rest);
  if (command === "remove") return handleRemove(rest);
  if (command === "install") return handleInstall(rest);
  if (command === "uninstall") return handleUninstall(rest);
  if (command === "update") return handleUpdate(rest);
  if (command === "doctor") return handleDoctor(rest);
  if (command === "status") return handleStatus(rest);
  if (command === "overlay") return handleOverlay(rest);
  if (command === "themes" || command === "theme") return handleThemes(rest);
  if (command === "extensions" || command === "extension") return handleExtensions(rest);
  if (command === "marketplace" || command === "market") return handleMarketplace(rest);
  if (command === "completion") return handleCompletion(rest);

  process.stdout.write(`Command not implemented: ${command}\n\n`);
  printHelp();
  return 2;
}

run(process.argv.slice(2))
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    process.stderr.write(`Unexpected error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
