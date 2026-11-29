import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "index.ts");

async function runCli(args: readonly string[], env: NodeJS.ProcessEnv = {}): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ["--import", "tsx", CLI, ...args],
      { env: { ...process.env, ...env } },
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: failure.code ?? 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

test("exposes a stable CLI version", async () => {
  const result = await runCli(["--version"]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), "0.2.1");
});

test("checks for releases through an injectable version endpoint", async () => {
  const result = await runCli(["update", "--check", "--json"], {
    STREMIOX_VERSION_URL: "data:application/json,%7B%22tag_name%22%3A%22v9.9.9%22%7D",
  });
  assert.equal(result.code, 0, result.stderr);
  const payload = JSON.parse(result.stdout) as {
    status: string;
    data: {
      currentVersion: string;
      latestVersion: string;
      updateAvailable: boolean;
      checkOnly: boolean;
      applied: boolean;
      appliedVersion: string | null;
      installer: string | null;
    };
  };
  assert.equal(payload.status, "ok");
  assert.equal(payload.data.currentVersion, "0.2.1");
  assert.equal(payload.data.latestVersion, "9.9.9");
  assert.equal(payload.data.updateAvailable, true);
  assert.equal(payload.data.checkOnly, true);
});

test("doctor runs offline in an isolated environment without exposing secrets", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-doctor-"));
  try {
    const result = await runCli(["doctor", "--offline", "--json"], {
      APPDATA: path.join(root, "appdata"),
      LOCALAPPDATA: path.join(root, "localappdata"),
      STREMIOX_VERSION_URL: "",
    });
    assert.equal(result.code, 0, result.stderr);
    const payload = JSON.parse(result.stdout) as {
      status: string;
      data: {
        version: string;
        mode: string;
        status: string;
        summary: Record<string, number>;
        checks: Array<{ id: string; status: string; detail: string; facts?: object }>;
      };
    };
    assert.equal(payload.status, "ok");
    assert.equal(payload.data.mode, "offline");
    assert.equal(payload.data.version, "0.2.1");
    const ids = payload.data.checks.map((check) => check.id);
    for (const required of ["version", "stremio", "patch", "backups", "overlay", "marketplace", "sources", "install", "update"]) {
      assert.ok(ids.includes(required), `missing doctor check: ${required}`);
    }
    assert.equal(payload.data.checks.find((check) => check.id === "update")?.status, "skip");
    assert.ok(!payload.data.checks.some((check) => /ghp_|github_pat_|BEGIN .*PRIVATE KEY/.test(check.detail)));
    assert.equal(payload.data.summary.pass + payload.data.summary.warn +
      payload.data.summary.fail + payload.data.summary.skip, payload.data.checks.length);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("doctor text output is readable", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-doctor-"));
  try {
    const result = await runCli(["doctor", "--offline"], {
      APPDATA: path.join(root, "appdata"),
      LOCALAPPDATA: path.join(root, "localappdata"),
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /StremioX doctor 0\.2\.1 \(offline\)/);
    assert.match(result.stdout, /Summary: \d+ pass/);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("marketplace sources audit is read-only and works offline", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-audit-cli-"));
  try {
    const result = await runCli(["marketplace", "sources", "audit", "--json"], {
      APPDATA: path.join(root, "appdata"),
      LOCALAPPDATA: path.join(root, "localappdata"),
    });
    assert.equal(result.code, 0, result.stderr);
    const payload = JSON.parse(result.stdout) as {
      status: string;
      data: {
        status: string;
        sources: unknown[];
        summary: { total: number; healthy: number; attention: number; disabled: number; cached: number };
      };
    };
    assert.equal(payload.status, "ok");
    assert.equal(payload.data.status, "ok", "a local catalog is available by default");
    assert.deepEqual(payload.data.sources, []);
    assert.equal(payload.data.summary.total, 0);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("help advertises doctor and source audit", async () => {
  const result = await runCli(["--help"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /stremiox doctor/);
  assert.match(result.stdout, /marketplace sources audit/);
});

test("install requires explicit confirmation before touching Stremio", async () => {
  const result = await runCli(["install", "--json"]);
  assert.equal(result.code, 2, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, "cancelled");
});
