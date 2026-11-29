import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { atomicWriteJson } from "@stremiox/core";
import test from "node:test";
import { buildDoctorReport, collectDoctorReport } from "../src/index.js";

async function isolatedEnv(): Promise<{ root: string; env: NodeJS.ProcessEnv }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-doctor-unit-"));
  return {
    root,
    env: {
      ...process.env,
      APPDATA: path.join(root, "appdata"),
      LOCALAPPDATA: path.join(root, "localappdata"),
      USERPROFILE: root,
    },
  };
}

async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
    () => undefined,
  );
}

test("builds a report with stable counts and an overall status", () => {
  const report = buildDoctorReport({
    mode: "offline",
    generatedAt: "2026-01-01T00:00:00.000Z",
    checks: [
      { id: "a", label: "A", status: "pass", detail: "fine" },
      { id: "b", label: "B", status: "warn", detail: "careful" },
      { id: "c", label: "C", status: "skip", detail: "skipped" },
    ],
  });
  assert.equal(report.status, "attention");
  assert.deepEqual(report.summary, { pass: 1, warn: 1, fail: 0, skip: 1 });
  assert.equal(report.generatedAt, "2026-01-01T00:00:00.000Z");
});

test("collects offline checks without touching real Stremio state", async () => {
  const { root, env } = await isolatedEnv();
  try {
    const report = await collectDoctorReport({
      env,
      offline: true,
      generatedAt: "2026-01-01T00:00:00.000Z",
      overlay: null,
    });
    assert.equal(report.mode, "offline");
    assert.equal(report.generatedAt, "2026-01-01T00:00:00.000Z");
    assert.equal(report.checks.find((check) => check.id === "update")?.status, "skip");
    assert.equal(report.checks.find((check) => check.id === "backups")?.status, "warn");
    assert.equal(report.checks.find((check) => check.id === "install")?.status, "skip");
    const serialized = JSON.stringify(report);
    assert.ok(!serialized.includes(root), "report leaked a local path");
    assert.ok(!serialized.includes("token"), "report leaked a token field");
  } finally {
    await cleanup(root);
  }
});

test("reports a live overlay through caller-supplied state without reading its token", async () => {
  const { root, env } = await isolatedEnv();
  try {
    const overlayDirectory = path.join(env.APPDATA as string, "StremioX", "overlay");
    await mkdir(overlayDirectory, { recursive: true });
    await atomicWriteJson(path.join(overlayDirectory, "overlay-state.json"), {
      version: 1,
      port: 11470,
      token: "super-secret-token-value",
      startedAt: "2026-01-01T00:00:00.000Z",
      pid: 42,
      sourceUrl: "https://app.strem.io/shell-v4.4/",
      uiBuild: "d81e11",
      backendPort: null,
    });
    const report = await collectDoctorReport({ env, offline: true });
    const check = report.checks.find((item) => item.id === "overlay");
    assert.equal(check?.status, "warn");
    assert.ok(!JSON.stringify(report).includes("super-secret-token-value"));

    const live = await collectDoctorReport({
      env,
      offline: true,
      overlay: {
        status: "running",
        host: "127.0.0.1",
        port: 11470,
        activeBackendPort: null,
        source: "live",
      },
    });
    const liveCheck = live.checks.find((item) => item.id === "overlay");
    assert.equal(liveCheck?.status, "pass");
    assert.equal(liveCheck?.facts?.port, 11470);
  } finally {
    await cleanup(root);
  }
});

test("reports the injected release version and never fabricates a download", async () => {
  const { root, env } = await isolatedEnv();
  try {
    const report = await collectDoctorReport({
      env,
      offline: false,
      latestVersion: "9.9.9",
      generatedAt: "2026-01-01T00:00:00.000Z",
      overlay: null,
    });
    const check = report.checks.find((item) => item.id === "update");
    assert.equal(check?.status, "warn");
    assert.equal(check?.facts?.latest, "9.9.9");
    assert.equal(check?.facts?.available, true);
  } finally {
    await cleanup(root);
  }
});

test("ignores unreadable state files instead of failing the whole report", async () => {
  const { root, env } = await isolatedEnv();
  try {
    const overlayDirectory = path.join(env.APPDATA as string, "StremioX", "overlay");
    await mkdir(overlayDirectory, { recursive: true });
    await writeFile(path.join(overlayDirectory, "overlay-state.json"), "{not-json", "utf8");
    const report = await collectDoctorReport({ env, offline: true });
    assert.equal(report.checks.find((check) => check.id === "overlay")?.status, "warn");
  } finally {
    await cleanup(root);
  }
});
