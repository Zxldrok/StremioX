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
  isWindowsProcessRunning,
  type OperationResult,
  type OperationStatus,
} from "@stremiox/core";
import { detectStremioInstallation, type DetectionResult } from "@stremiox/detector";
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
import { fileURLToPath } from "node:url";
import {
  applyPatch,
  readActivePatch,
  removePatch,
  type ApplyPatchResult,
  type PatchPlan,
  type RemovePatchResult,
  type StrategyId,
} from "@stremiox/patcher";

const CLI_VERSION = "0.1.0";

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

Planned commands (not implemented):
  doctor, marketplace, update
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
  const detection = await detectStremioInstallation();
  if (detection.status === "found" && detection.installation?.version) {
    const context = await writeThemeContext({
      shellVersion: detection.installation.version,
      uiBuild,
    });
    if (context.status !== "ok") {
      process.stderr.write(`Theme compatibility context was not updated: ${context.message}\n`);
    }
    const extensionContext = await writeExtensionContext({
      shellVersion: detection.installation.version,
      uiBuild,
    });
    if (extensionContext.status !== "ok") {
      process.stderr.write(
        `Extension compatibility context was not updated: ${extensionContext.message}\n`,
      );
    }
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
    const detection = await detectStremioInstallation();
    const shellVersion = parsed.shellVersion ??
      (detection.status === "found" ? detection.installation?.version ?? null : null);
    if (!shellVersion) {
      return emitOperation(
        fail(
          "incompatible",
          parsed.shellVersion
            ? `Invalid theme shell version: ${parsed.shellVersion}`
            : detection.message,
        ),
        parsed.json,
      );
    }
    const result = await installTheme({
      source: parsed.source ?? "",
      compatibility: {
        shellVersion,
        uiBuild: parsed.uiBuild ?? DEFAULT_UI_BUILD,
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
    const detection = await detectStremioInstallation();
    const shellVersion = parsed.shellVersion ??
      (detection.status === "found" ? detection.installation?.version ?? null : null);
    if (!shellVersion) {
      return emitOperation(
        fail(
          "incompatible",
          parsed.shellVersion
            ? `Invalid extension shell version: ${parsed.shellVersion}`
            : detection.message,
        ),
        parsed.json,
      );
    }
    const result = await installExtension({
      source: parsed.source ?? "",
      compatibility: {
        shellVersion,
        uiBuild: parsed.uiBuild ?? DEFAULT_UI_BUILD,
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
  if (command === "status") return handleStatus(rest);
  if (command === "overlay") return handleOverlay(rest);
  if (command === "themes" || command === "theme") return handleThemes(rest);
  if (command === "extensions" || command === "extension") return handleExtensions(rest);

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
