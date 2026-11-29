import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
  assert.equal(result.stdout.trim(), "0.4.2");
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
  assert.equal(payload.data.currentVersion, "0.4.2");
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
    assert.equal(payload.data.version, "0.4.2");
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
    assert.match(result.stdout, /StremioX doctor 0\.4\.2 \(offline\)/);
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

test("marketplace sources paths reports the isolated state root without secrets", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-paths-cli-"));
  try {
    const appdata = path.join(root, "appdata");
    const result = await runCli(["marketplace", "sources", "paths", "--json"], {
      APPDATA: appdata,
      LOCALAPPDATA: path.join(root, "localappdata"),
    });
    assert.equal(result.code, 0, result.stderr);
    const payload = JSON.parse(result.stdout) as {
      status: string;
      message: string;
      data: {
        paths: Record<string, string>;
        counts: { sources: number; snapshots: number; packages: number };
      };
    };
    assert.equal(payload.status, "ok");
    assert.equal(payload.data.paths.sources, path.join(appdata, "StremioX", "marketplace", "catalogs", "sources.json"));
    assert.equal(payload.data.paths.snapshots, path.join(appdata, "StremioX", "marketplace", "catalogs", "remote-snapshots.json"));
    assert.equal(payload.data.counts.sources, 0);
    assert.ok(!/PRIVATE KEY|ghp_|github_pat_/.test(result.stdout));
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("help advertises doctor, source paths, source audit, creator publishing and completion", async () => {
  const result = await runCli(["--help"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /stremiox doctor/);
  assert.match(result.stdout, /marketplace sources paths/);
  assert.match(result.stdout, /marketplace sources audit/);
  assert.match(result.stdout, /marketplace publish template/);
  assert.match(result.stdout, /stremiox completion powershell/);
});

test("marketplace publish info exposes GitHub guidance without credentials", async () => {
  const result = await runCli(["marketplace", "publish", "info", "--json"]);
  assert.equal(result.code, 0, result.stderr);
  const payload = JSON.parse(result.stdout) as {
    status: string;
    data: {
      manifestFile: string;
      extensionPermissions: string[];
      links: Record<string, string>;
    };
  };
  assert.equal(payload.status, "ok");
  assert.equal(payload.data.manifestFile, "stremiox.json");
  assert.deepEqual(payload.data.extensionPermissions, ["badge", "notice", "style-css"]);
  assert.match(payload.data.links.submit ?? "", /github\.com\/Zxldrok\/StremioX-Marketplace\/pulls/);
  assert.doesNotMatch(result.stdout, /ghp_|github_pat_|client_secret/i);
});

test("marketplace publish creates and validates a real creator project", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-publish-cli-"));
  const target = path.join(root, "creator-theme");
  const env = {
    APPDATA: path.join(root, "appdata"),
    LOCALAPPDATA: path.join(root, "localappdata"),
  };
  try {
    const created = await runCli([
      "marketplace", "publish", "template", target,
      "--kind", "theme",
      "--id", "cli-theme",
      "--name", "CLI Theme",
      "--author", "Example Creator",
      "--author-url", "https://github.com/example",
      "--repository", "https://github.com/example/creator",
      "--json",
    ], env);
    assert.equal(created.code, 0, created.stderr);
    const createdPayload = JSON.parse(created.stdout) as {
      status: string;
      data: { directory: string; files: string[] };
    };
    assert.equal(createdPayload.status, "ok");
    assert.ok(createdPayload.data.files.includes("stremiox.json"));

    const validated = await runCli([
      "marketplace", "publish", "validate", target,
      "--raw-base", "https://raw.githubusercontent.com/example/creator/v1.0.0",
      "--json",
    ], env);
    assert.equal(validated.code, 0, validated.stderr);
    const validationPayload = JSON.parse(validated.stdout) as {
      status: string;
      data: {
        files: string[];
        entry: { id: string; trust: string; integrity: Record<string, string> };
      };
    };
    assert.equal(validationPayload.status, "ok");
    assert.equal(validationPayload.data.entry.id, "cli-theme");
    assert.equal(validationPayload.data.entry.trust, "community");
    assert.ok(validationPayload.data.entry.integrity["manifest.json"]);

    await writeFile(path.join(target, "theme.css"), "html { --tampered: 1; }\n");
    const rejected = await runCli([
      "marketplace", "publish", "validate", target,
      "--raw-base", "https://raw.githubusercontent.com/example/creator/v1.0.0",
      "--json",
    ], env);
    assert.equal(rejected.code, 1);
    const rejectedPayload = JSON.parse(rejected.stdout) as { status: string; message: string };
    assert.equal(rejectedPayload.status, "error");
    assert.match(rejectedPayload.message, /SHA-256 mismatch/);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("completion powershell emits a static, offline completer", async () => {
  const result = await runCli(["completion", "powershell"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Register-ArgumentCompleter -Native -CommandName 'stremiox'/);
  for (const token of [
    "__root", "completion", "marketplace.sources.paths", "marketplace.sources.audit", "marketplace.publish", "--offline",
    "managed-launcher", "shortcut-arguments",
  ]) {
    assert.ok(result.stdout.includes(token), `missing completion token: ${token}`);
  }
  assert.doesNotMatch(result.stdout, /Invoke-WebRequest|iwr |curl|https:\/\//);
  assert.doesNotMatch(result.stdout, /ghp_|github_pat_|BEGIN .*PRIVATE KEY/);
});

test("completion pwsh alias emits the same script", async () => {
  const result = await runCli(["completion", "pwsh"]);
  assert.equal(result.code, 0, result.stderr);
  const primary = await runCli(["completion", "powershell"]);
  assert.equal(result.stdout, primary.stdout);
});

test("completion rejects unsupported shells and unexpected arguments", async () => {
  const unsupported = await runCli(["completion", "bash"]);
  assert.equal(unsupported.code, 2);
  assert.match(unsupported.stdout, /Unsupported completion shell: bash/);
  const extra = await runCli(["completion", "powershell", "--json"]);
  assert.equal(extra.code, 2);
  assert.match(extra.stdout, /Unexpected completion arguments/);
});

test("completion help is available without writing anything", async () => {
  const result = await runCli(["completion", "--help"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /stremiox completion powershell/);
  assert.doesNotMatch(result.stdout, /Register-ArgumentCompleter/);
});

test("generated PowerShell completer is syntactically valid", async () => {
  if (process.platform !== "win32") return;
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-completion-"));
  try {
    const generated = await runCli(["completion", "powershell"]);
    assert.equal(generated.code, 0, generated.stderr);
    const file = path.join(root, "stremiox.completion.ps1");
    await writeFile(file, generated.stdout, "utf8");
    const escaped = file.replace(/'/g, "''");
    const command =
      "$tokens = $null; $errors = $null; " +
      `[void][System.Management.Automation.Language.Parser]::ParseFile('${escaped}', [ref]$tokens, [ref]$errors); ` +
      "if ($errors.Count -gt 0) { $errors | ForEach-Object { $_.Message }; exit 1 }";
    try {
      await execFileAsync("powershell.exe", ["-NoProfile", "-Command", command]);
    } catch (error) {
      assert.fail(`PowerShell parser rejected the generated completer: ${String(error)}`);
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("generated PowerShell completer resolves commands, flags and values", async () => {
  if (process.platform !== "win32") return;
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-completion-"));
  try {
    const generated = await runCli(["completion", "powershell"]);
    assert.equal(generated.code, 0, generated.stderr);
    const completionFile = path.join(root, "stremiox.completion.ps1");
    await writeFile(completionFile, generated.stdout, "utf8");
    const escaped = completionFile.replace(/'/g, "''");
    const qa = [
      "$ErrorActionPreference = 'Stop'",
      `. '${escaped}'`,
      "function Get-StremioXTestItems([string]$line) {",
      "  $result = TabExpansion2 -inputScript $line -cursorColumn $line.Length",
      "  return @($result.CompletionMatches | ForEach-Object { $_.CompletionText })",
      "}",
      "foreach ($case in @(",
      "  'stremiox back',",
      "  'stremiox marketplace sour',",
      "  'stremiox apply --strategy man',",
      "  'stremiox doctor --o',",
      "  'stremiox marketplace publish val',",
      "  'stremiox completion pow'",
      ")) {",
      "  Write-Output (\"CASE {0}: {1}\" -f $case, ((Get-StremioXTestItems $case) -join ','))",
      "}",
    ].join("\n");
    const qaFile = path.join(root, "qa.ps1");
    await writeFile(qaFile, qa, "utf8");
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      qaFile,
    ]);
    assert.match(stdout, /CASE stremiox back: backup/);
    assert.match(stdout, /CASE stremiox marketplace sour: sources/);
    assert.match(stdout, /CASE stremiox apply --strategy man: managed-launcher/);
    assert.match(stdout, /CASE stremiox doctor --o: --offline/);
    assert.match(stdout, /CASE stremiox marketplace publish val: validate/);
    assert.match(stdout, /CASE stremiox completion pow: powershell/);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
});

test("install requires explicit confirmation before touching Stremio", async () => {
  const result = await runCli(["install", "--json"]);
  assert.equal(result.code, 2, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, "cancelled");
});
