import path from "node:path";
import { listBackups, verifyBackup } from "@stremiox/backup";
import {
  compareVersions,
  getLocalAppDataDirectory,
  getStremioXHome,
  isFile,
  parseVersion,
  readJsonFile,
  STREMIOX_VERSION,
} from "@stremiox/core";
import { detectStremioInstallation } from "@stremiox/detector";
import {
  getMarketplaceOverview,
  getMarketplaceStoragePaths,
  listSources,
} from "@stremiox/marketplace";
import { readActivePatch } from "@stremiox/patcher";
import { buildDoctorReport, type DoctorCheck, type DoctorReport } from "./report.js";

export interface DoctorOverlaySnapshot {
  status: "running" | "stopped" | "stale";
  host?: string;
  port?: number;
  activeBackendPort?: number | null;
  source: "live" | "state-file";
}

export interface DoctorOptions {
  env?: NodeJS.ProcessEnv;
  /** Skips the release lookup and keeps every probe local. */
  offline?: boolean;
  /** Supplied by the CLI or the panel so the doctor never opens a socket itself. */
  overlay?: DoctorOverlaySnapshot | null;
  /** Supplied by the caller that already performs the signed release lookup. */
  latestVersion?: string | null;
  latestVersionError?: string | null;
  generatedAt?: string;
}

function redact(message: string, env: NodeJS.ProcessEnv): string {
  let detail = message;
  for (const key of ["USERPROFILE", "HOME", "APPDATA", "LOCALAPPDATA"] as const) {
    const value = env[key];
    if (value && value.length > 2) detail = detail.split(value).join("~");
  }
  return detail.slice(0, 300);
}

function errorDetail(error: unknown, env: NodeJS.ProcessEnv): string {
  return redact(error instanceof Error ? error.message : String(error), env);
}

async function guarded(
  check: DoctorCheck,
  run: () => Promise<DoctorCheck>,
  env: NodeJS.ProcessEnv,
): Promise<DoctorCheck> {
  try {
    return await run();
  } catch (error) {
    return { ...check, status: "fail", detail: errorDetail(error, env) };
  }
}

async function overlayFromFile(env: NodeJS.ProcessEnv): Promise<DoctorOverlaySnapshot | null> {
  const statePath = path.join(getStremioXHome(env), "overlay", "overlay-state.json");
  if (!(await isFile(statePath))) return null;
  try {
    const parsed = await readJsonFile<{ port?: unknown; pid?: unknown }>(statePath);
    return {
      status: "stale",
      ...(typeof parsed.port === "number" ? { port: parsed.port } : {}),
      source: "state-file",
    };
  } catch {
    return { status: "stale", source: "state-file" };
  }
}

/**
 * Collects a read-only picture of a StremioX installation. Every probe either
 * uses already-validated workspace helpers or explicit caller-supplied data;
 * nothing is repaired, installed, launched or written here.
 */
export async function collectDoctorReport(
  options: DoctorOptions = {},
): Promise<DoctorReport> {
  const env = options.env ?? process.env;
  const offline = options.offline === true;
  const checks: DoctorCheck[] = [];

  checks.push({
    id: "version",
    label: "StremioX version",
    status: "pass",
    detail: `Running ${STREMIOX_VERSION}`,
    facts: { version: STREMIOX_VERSION },
  });

  checks.push(await guarded(
    { id: "stremio", label: "Stremio Desktop", status: "skip", detail: "Detection unavailable" },
    async () => {
      const detection = await detectStremioInstallation({ env });
      const installation = detection.installation;
      if (detection.status === "found" && installation) {
        return {
          id: "stremio",
          label: "Stremio Desktop",
          status: installation.version ? "pass" : "warn",
          detail: installation.version
            ? `Detected Stremio ${installation.version} (${installation.confidence})`
            : "Stremio detected but its version could not be read",
          facts: {
            version: installation.version ?? null,
            confidence: installation.confidence,
          },
        };
      }
      return {
        id: "stremio",
        label: "Stremio Desktop",
        status: "warn",
        detail: "Stremio Desktop was not detected; patching will refuse to run",
      };
    },
    env,
  ));

  checks.push(await guarded(
    { id: "patch", label: "Applied patch", status: "skip", detail: "Patch state unavailable" },
    async () => {
      const plan = await readActivePatch(env);
      if (!plan) {
        return {
          id: "patch",
          label: "Applied patch",
          status: "skip",
          detail: "No StremioX patch is active; the official launcher is untouched",
        };
      }
      return {
        id: "patch",
        label: "Applied patch",
        status: "pass",
        detail: `Active strategy: ${plan.strategyId}`,
        facts: { strategy: plan.strategyId, targets: plan.targets.length },
      };
    },
    env,
  ));

  checks.push(await guarded(
    { id: "backups", label: "Backup integrity", status: "skip", detail: "Backup state unavailable" },
    async () => {
      const summaries = await listBackups({ env });
      if (summaries.length === 0) {
        return {
          id: "backups",
          label: "Backup integrity",
          status: "warn",
          detail: "No rollback backup has been created yet",
          facts: { count: 0 },
        };
      }
      const latest = summaries[0];
      if (!latest) {
        return {
          id: "backups",
          label: "Backup integrity",
          status: "warn",
          detail: "No readable backup manifest was found",
          facts: { count: summaries.length },
        };
      }
      const verification = await verifyBackup(latest.id, { env });
      return {
        id: "backups",
        label: "Backup integrity",
        status: verification.valid ? "pass" : "warn",
        detail: verification.valid
          ? `Latest backup ${latest.id} is intact (${summaries.length} total)`
          : `Latest backup ${latest.id} needs attention: ${verification.issues[0] ?? "unknown issue"}`,
        facts: { count: summaries.length, valid: verification.valid },
      };
    },
    env,
  ));

  checks.push(await guarded(
    { id: "overlay", label: "Loopback overlay", status: "skip", detail: "Overlay state unavailable" },
    async () => {
      const live = options.overlay ?? (await overlayFromFile(env));
      if (!live) {
        return {
          id: "overlay",
          label: "Loopback overlay",
          status: "skip",
          detail: "Overlay is not running",
        };
      }
      if (live.status === "running") {
        return {
          id: "overlay",
          label: "Loopback overlay",
          status: "pass",
          detail: `Responding on ${live.host ?? "127.0.0.1"}:${live.port ?? "unknown"}`,
          facts: {
            host: live.host ?? "127.0.0.1",
            port: live.port ?? null,
            backendPort: live.activeBackendPort ?? null,
            source: live.source,
          },
        };
      }
      return {
        id: "overlay",
        label: "Loopback overlay",
        status: "warn",
        detail: "Overlay state file exists but no live daemon responded",
        facts: { port: live.port ?? null, source: live.source },
      };
    },
    env,
  ));

  checks.push(await guarded(
    { id: "marketplace", label: "Marketplace catalog", status: "skip", detail: "Catalog unavailable" },
    async () => {
      const result = await getMarketplaceOverview({ env });
      if (result.status !== "ok" || !result.data) {
        return {
          id: "marketplace",
          label: "Marketplace catalog",
          status: "warn",
          detail: redact(result.message, env),
        };
      }
      const counts = result.data.counts;
      return {
        id: "marketplace",
        label: "Marketplace catalog",
        status: "pass",
        detail: `${counts.local} local and ${counts.remote} signed remote package(s)`,
        facts: { ...counts, sources: result.data.sources.length },
      };
    },
    env,
  ));

  checks.push(await guarded(
    { id: "sources", label: "Signed sources", status: "skip", detail: "Source state unavailable" },
    async () => {
      const result = await listSources(env);
      if (result.status !== "ok" || !result.data) {
        return {
          id: "sources",
          label: "Signed sources",
          status: "warn",
          detail: redact(result.message, env),
        };
      }
      const sources = result.data;
      if (sources.length === 0) {
        return {
          id: "sources",
          label: "Signed sources",
          status: "skip",
          detail: "No remote source registered; the local catalog remains usable",
          facts: { count: 0, ...getMarketplaceStoragePaths(env) },
        };
      }
      const healthy = sources.every((source) =>
        source.enabled &&
        Object.keys(source.publicKeys).length > 0 &&
        source.minSignatures <= Object.keys(source.publicKeys).length &&
        /^https:\/\//i.test(source.url),
      );
      return {
        id: "sources",
        label: "Signed sources",
        status: healthy ? "pass" : "warn",
        detail: healthy
          ? `${sources.length} source(s) have pinned keys and HTTPS URLs`
          : "One or more sources have missing keys, a bad policy or a non-HTTPS URL",
        facts: {
          count: sources.length,
          enabled: sources.filter((source) => source.enabled).length,
          ...getMarketplaceStoragePaths(env),
        },
      };
    },
    env,
  ));

  checks.push(await guarded(
    { id: "install", label: "Local installation", status: "skip", detail: "Install metadata unavailable" },
    async () => {
      const metadata = path.join(getLocalAppDataDirectory(env), "StremioX", "install.json");
      if (!(await isFile(metadata))) {
        return {
          id: "install",
          label: "Local installation",
          status: "skip",
          detail: "No standalone installation metadata found (source checkout or portable use)",
        };
      }
      return {
        id: "install",
        label: "Local installation",
        status: "pass",
        detail: "Standalone installation metadata is present",
      };
    },
    env,
  ));

  if (offline) {
    checks.push({
      id: "update",
      label: "Release check",
      status: "skip",
      detail: "Skipped in offline mode",
    });
  } else {
    checks.push(await guarded(
      { id: "update", label: "Release check", status: "skip", detail: "Release check unavailable" },
      async () => {
        if (options.latestVersionError || options.latestVersion === undefined || options.latestVersion === null) {
          return {
            id: "update",
            label: "Release check",
            status: "warn",
            detail: options.latestVersionError
              ? redact(options.latestVersionError, env)
              : "No release information was provided",
          };
        }
        const latest = parseVersion(options.latestVersion);
        if (!latest) {
          return {
            id: "update",
            label: "Release check",
            status: "warn",
            detail: "Release response did not contain a stable version",
          };
        }
        const current = parseVersion(STREMIOX_VERSION);
        if (!current) {
          return { id: "update", label: "Release check", status: "fail", detail: "Installed version is invalid" };
        }
        const available = compareVersions(latest, current) > 0;
        return {
          id: "update",
          label: "Release check",
          status: available ? "warn" : "pass",
          detail: available
            ? `Update available: ${STREMIOX_VERSION} → ${options.latestVersion.replace(/^v/, "")}`
            : `Up to date at ${STREMIOX_VERSION}`,
          facts: { current: STREMIOX_VERSION, latest: options.latestVersion.replace(/^v/, ""), available },
        };
      },
      env,
    ));
  }

  return buildDoctorReport({
    checks,
    mode: offline ? "offline" : "full",
    ...(options.generatedAt === undefined ? {} : { generatedAt: options.generatedAt }),
  });
}
