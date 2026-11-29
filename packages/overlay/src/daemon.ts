import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { ensureDirectory, fail, ok, type OperationResult } from "@stremiox/core";
import {
  clearOverlayState,
  getOverlayLogPath,
  readOverlayState,
  writeOverlayState,
} from "./paths.js";
import {
  isOverlayRuntimeState,
  type OverlayRuntimeState,
  type OverlayStateFile,
} from "./types.js";

const execFileAsync = promisify(execFile);
const DEFAULT_DAEMON_TIMEOUT_MS = 10000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function portOpen(port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    let settled = false;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(200);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

interface HealthResponse {
  status: number;
  state: OverlayRuntimeState | undefined;
}

async function requestHealth(
  port: number,
  token: string,
): Promise<HealthResponse | undefined> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/stremiox/health`, {
      method: "GET",
      headers: { "x-stremiox-token": token },
      signal: AbortSignal.timeout(600),
    });
    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      return { status: response.status, state: undefined };
    }
    return {
      status: response.status,
      state: isOverlayRuntimeState(parsed) ? parsed : undefined,
    };
  } catch {
    return undefined;
  }
}

async function requestShutdown(port: number, token: string): Promise<number | undefined> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/stremiox/shutdown`, {
      method: "POST",
      headers: { "x-stremiox-token": token },
      signal: AbortSignal.timeout(1500),
    });
    return response.status;
  } catch {
    return undefined;
  }
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function killPid(pid: number): Promise<void> {
  if (!isProcessAlive(pid)) return;
  if (process.platform === "win32") {
    await execFileAsync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
    }).catch(() => undefined);
  } else {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // The child may already have exited.
    }
  }
}

async function killChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (child.pid) await killPid(child.pid);
}

async function logTail(env: NodeJS.ProcessEnv): Promise<string> {
  try {
    return (await readFile(getOverlayLogPath(env), "utf8")).slice(-1500);
  } catch {
    return "";
  }
}

let operationQueue: Promise<unknown> = Promise.resolve();

function withDaemonLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = operationQueue.then(operation, operation);
  operationQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export interface StartOverlayDaemonOptions {
  env?: NodeJS.ProcessEnv;
  entryPath: string;
  entryIsTs: boolean;
  port?: number;
  backendPort?: number | null;
  sourceUrl?: string;
  uiBuild?: string;
  showBadge?: boolean;
  timeoutMs?: number;
}

async function startOverlayDaemonLocked(
  options: StartOverlayDaemonOptions,
): Promise<OperationResult<OverlayStateFile>> {
  const env = options.env ?? process.env;
  const port = options.port ?? 11470;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DAEMON_TIMEOUT_MS;

  const existing = await readOverlayState(env);
  if (existing) {
    const health = await requestHealth(existing.port, existing.token);
    if (health?.status === 200 && health.state) {
      if (isProcessAlive(existing.pid)) {
        return ok(existing, `StremioX overlay is already running on port ${port}`);
      }
      await clearOverlayState(env);
      return fail(
        "incompatible",
        `Overlay state references a stale process on port ${existing.port}`,
      );
    }
    await clearOverlayState(env);
  }
  if (await portOpen(port)) {
    return fail(
      "incompatible",
      `Port ${port} is already in use by a process that is not the StremioX overlay`,
    );
  }

  const token = randomBytes(24).toString("hex");
  let state: OverlayStateFile = {
    version: 1,
    port,
    token,
    startedAt: new Date().toISOString(),
    pid: 0,
    sourceUrl: options.sourceUrl ?? "https://app.strem.io/shell-v4.4/",
    uiBuild: options.uiBuild ?? "d81e11",
    backendPort: options.backendPort ?? null,
  };
  await writeOverlayState(state, env);

  const childEnv: NodeJS.ProcessEnv = {
    ...env,
    STREMIOX_OVERLAY_TOKEN: token,
    STREMIOX_OVERLAY_PORT: String(port),
    STREMIOX_OVERLAY_HOST: "127.0.0.1",
    STREMIOX_OVERLAY_SOURCE: state.sourceUrl,
    STREMIOX_OVERLAY_UI_BUILD: state.uiBuild,
    STREMIOX_OVERLAY_BACKEND_PORT: state.backendPort === null ? "" : String(state.backendPort),
    STREMIOX_OVERLAY_BADGE: options.showBadge === false ? "0" : "1",
  };

  await ensureDirectory(path.dirname(getOverlayLogPath(env)));
  const log = await open(getOverlayLogPath(env), "a");
  let child: ChildProcess | undefined;
  let spawnError: unknown;
  try {
    const args = [
      ...(options.entryIsTs ? ["--import", "tsx"] : []),
      options.entryPath,
      "overlay",
      "serve",
      "--json",
    ];
    child = spawn(process.execPath, args, {
      cwd: process.cwd(),
      env: childEnv,
      detached: true,
      stdio: ["ignore", log.fd, log.fd],
      windowsHide: true,
    });
    child.once("error", (error) => {
      spawnError = error;
    });
    child.unref();
    if (!child.pid) throw new Error("Overlay child process did not expose a pid");
    state = { ...state, pid: child.pid };
    await writeOverlayState(state, env);
  } catch (error) {
    spawnError = error;
  } finally {
    await log.close();
  }

  if (spawnError !== undefined || !child?.pid) {
    if (child) await killChild(child);
    await clearOverlayState(env);
    const message = spawnError instanceof Error ? spawnError.message : String(spawnError);
    return fail("error", `StremioX overlay failed to start: ${message}`);
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null || spawnError !== undefined) {
      await killChild(child);
      await clearOverlayState(env);
      return fail("error", "StremioX overlay child process exited before becoming ready");
    }
    const health = await requestHealth(port, token);
    if (health?.status === 200 && health.state) {
      return ok(state, `StremioX overlay started on port ${port}`);
    }
    await delay(200);
  }

  await killChild(child);
  await clearOverlayState(env);
  return fail(
    "error",
    `StremioX overlay did not become ready on port ${port}. Log: ${(await logTail(env)).trim() || "no log output"}`,
  );
}

export async function startOverlayDaemon(
  options: StartOverlayDaemonOptions,
): Promise<OperationResult<OverlayStateFile>> {
  return withDaemonLock(() => startOverlayDaemonLocked(options));
}

export interface OverlayControlOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export async function getOverlayStatus(
  options: OverlayControlOptions = {},
): Promise<OperationResult<OverlayRuntimeState>> {
  const env = options.env ?? process.env;
  const state = await readOverlayState(env);
  if (!state) return fail("error", "No StremioX overlay is running");
  const health = await requestHealth(state.port, state.token);
  if (!health || health.status !== 200 || !health.state) {
    return fail("error", `Overlay state exists but port ${state.port} is not responding`);
  }
  return ok(health.state, `StremioX overlay running on port ${state.port}`);
}

async function stopOverlayDaemonLocked(
  options: OverlayControlOptions = {},
): Promise<OperationResult<{ stopped: boolean }>> {
  const env = options.env ?? process.env;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DAEMON_TIMEOUT_MS;
  const state = await readOverlayState(env);
  if (!state) return fail("error", "No StremioX overlay is running");

  const status = await requestShutdown(state.port, state.token);
  if (status !== 200) {
    return fail("error", `Overlay did not accept the shutdown request (status ${status ?? "none"})`);
  }

  const deadline = Date.now() + timeoutMs;
  let stillRunning = false;
  while (Date.now() < deadline) {
    const health = await requestHealth(state.port, state.token);
    if (!health || health.status !== 200 || !health.state) break;
    stillRunning = true;
    await delay(150);
  }
  if (stillRunning) {
    const health = await requestHealth(state.port, state.token);
    if (health?.status === 200 && health.state) {
      await killPid(state.pid);
      await delay(150);
    }
  }
  await clearOverlayState(env);
  return ok({ stopped: true }, `StremioX overlay stopped on port ${state.port}`);
}

export async function stopOverlayDaemon(
  options: OverlayControlOptions = {},
): Promise<OperationResult<{ stopped: boolean }>> {
  return withDaemonLock(() => stopOverlayDaemonLocked(options));
}
