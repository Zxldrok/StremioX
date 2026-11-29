import assert from "node:assert/strict";
import { execFile } from "node:child_process";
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
  assert.equal(result.stdout.trim(), "0.2.0");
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
  assert.equal(payload.data.currentVersion, "0.2.0");
  assert.equal(payload.data.latestVersion, "9.9.9");
  assert.equal(payload.data.updateAvailable, true);
  assert.equal(payload.data.checkOnly, true);
});

test("install requires explicit confirmation before touching Stremio", async () => {
  const result = await runCli(["install", "--json"]);
  assert.equal(result.code, 2, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, "cancelled");
});
