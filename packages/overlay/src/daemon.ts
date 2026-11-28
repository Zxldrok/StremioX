import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { ensureDirectory, fail, ok, type OperationResult } from "@stremiox/core";
import {
  clearOverlayState,
  getOverlayLogPath,
  readOverlayState,
  writeOverlayState,
} from "./paths.js";
import type { OverlayRuntimeState, OverlayStateFile } from "./types.js";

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

async function requestHealth(
  port: number,
  token: string | undefined,
  method: "GET" | "POST" = "GET",
): Promise<{ status: number; body: unknown } | undefined> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/stremiox/health${
      method === "POST" ? "" : ""
    }`, {
      method,
      headers: token ? { "x-stremiox-token": token } : {},
      signal: AbortSignal.timeout(600),
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
    return { status: response.status, body };
  } catch {
    return undefined;
  }
}

async function requestShutdown(port: number, token: string | undefined): Promise<number | undefined> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/stremiox/shutdown`, {
      method: "POST",
      headers: token ? { "x-stremiox-token": token } : {},
      signal: AbortSignal.timeout(1000),
    });
    return response.status;
  } catch {
    return undefined;
  }
}

async function logTail(env: NodeJS.ProcessEnv): Promise<string> {
  try {
    return (await readFile(getOverlayLogPath(env), "utf8")).slice(-1500);
  } catch {
    return "";
  }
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

export async function startOverlayDaemon(
  options: StartOverlayDaemonOptions,
): Promise<OperationResult<OverlayStateFile>> {
  const env = options.env ?? process.env;
  const port = options.port ?? 11470;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DAEMON_TIMEOUT_MS;

  const existing = await readOverlayState(env);
  if (existing && (await requestHealth(port, existing.token))) {
    return ok(existing, `StremioX overlay is already running on port ${port}`);
  }
  if (existing) await clearOverlayState(env);
  if (await portOpen(port)) {
    return fail(
      "incompatible",
      `Port ${port} is already in use by a process that is not the StremioX overlay`,
    );
  }

  const token = randomBytes(24).toString("hex");
  const state: OverlayStateFile = {
    version: 1,
    port,
    token,
    startedAt: new Date().toISOString(),
    pid: process.pid,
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
    child.once("error", () => undefined);
    child.unref();
  } finally {
    await log.close();
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    const health = await requestHealth(port, token);
    if (health && health.status === 200) return ok(state, `StremioX overlay started on port ${port}`);
    await delay(200);
  }

  await clearOverlayState(env);
  return fail(
    "error",
    `StremioX overlay did not become ready on port ${port}. Log: ${(await logTail(env)).trim() || "no log output"}`,
  );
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
  if (!health || health.status !== 200) {
    return fail("error", `Overlay state exists but port ${state.port} is not responding`);
  }
  return ok(health.body as OverlayRuntimeState, `StremioX overlay running on port ${state.port}`);
}

export async function stopOverlayDaemon(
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
  while (Date.now() < deadline) {
    if (!(await requestHealth(state.port, state.token))) break;
    await delay(150);
  }
  await clearOverlayState(env);
  return ok({ stopped: true }, `StremioX overlay stopped on port ${state.port}`);
}
