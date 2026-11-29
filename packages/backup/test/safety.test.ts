import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  atomicWriteFile,
  copyFileIfExists,
  createEmptyState,
  getStatePath,
  readState,
  readStateResult,
  writeState,
} from "@stremiox/core";
import { createBackup } from "../src/create.js";
import { getManifestPath } from "../src/paths.js";
import {
  isForbiddenBackupTarget,
  isSafeBackupTarget,
  resolveSafeBackupTarget,
} from "../src/safety.js";
import { resolveBackupFile, verifyBackup } from "../src/verify.js";

interface Fixture {
  root: string;
  env: NodeJS.ProcessEnv;
  directory: string;
}

async function makeFixture(): Promise<Fixture> {
  // Canonicalise the fixture root for the same 8.3 short-path reason as backup.test.ts.
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "stremiox-safety-test-")));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  const directory = path.join(root, "targets");
  await mkdir(directory, { recursive: true });
  return { root, env, directory };
}

const execFileAsync = promisify(execFile);

async function cleanup(fixture: Fixture): Promise<void> {
  await rm(fixture.root, { recursive: true, force: true });
}

async function isFileForTest(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
}

test("backup targets are allowlist-oriented and managed launcher is permitted", async () => {
  const fixture = await makeFixture();
  try {
    const appData = fixture.env.APPDATA ?? "";
    const managedLauncher = path.join(appData, "StremioX", "launchers", "StremioX.cmd");
    const arbitrary = path.join(fixture.directory, "random.txt");
    await writeFile(arbitrary, "not managed", "utf8");

    assert.equal(isSafeBackupTarget(arbitrary, fixture.env), false);
    assert.equal(isSafeBackupTarget(arbitrary, fixture.env, {
      allowedRoots: [fixture.directory],
    }), true);
    assert.equal(isSafeBackupTarget(managedLauncher, fixture.env), true);
    assert.equal(isForbiddenBackupTarget(managedLauncher, fixture.env), false);
    assert.equal(
      isSafeBackupTarget(path.join(appData, "StremioX", "state.json"), fixture.env),
      false,
    );
    assert.equal(isSafeBackupTarget("relative.txt", fixture.env), false);
  } finally {
    await cleanup(fixture);
  }
});

test("safe target resolution rejects symlinks and hardlinks", async (t) => {
  const fixture = await makeFixture();
  try {
    const real = path.join(fixture.directory, "original.bin");
    await writeFile(real, "bytes", "utf8");
    assert.equal(
      await resolveSafeBackupTarget(real, fixture.env, {
        allowedRoots: [fixture.directory],
      }),
      await realpath(real),
    );

    const hard = path.join(fixture.directory, "hard.bin");
    try {
      await link(real, hard);
    } catch (error) {
      t.diagnostic(`hardlink creation unavailable: ${String(error)}`);
    }
    if (await isFileForTest(hard)) {
      await assert.rejects(
        resolveSafeBackupTarget(hard, fixture.env, { allowedTargets: [hard] }),
        /hardlink/i,
      );
    }

    const symbolic = path.join(fixture.directory, "symbolic.bin");
    try {
      await symlink(real, symbolic, "file");
    } catch (error) {
      t.skip(`symlink creation unavailable: ${String(error)}`);
      return;
    }
    await assert.rejects(
      resolveSafeBackupTarget(symbolic, fixture.env, { allowedTargets: [symbolic] }),
      /symlink/i,
    );
  } finally {
    await cleanup(fixture);
  }
});

test("safe target resolution rejects targets reached through junctions", async (t) => {
  if (process.platform !== "win32") {
    t.skip("junctions are Windows-only");
    return;
  }
  const fixture = await makeFixture();
  try {
    const realDirectory = path.join(fixture.directory, "real");
    await mkdir(realDirectory, { recursive: true });
    const real = path.join(realDirectory, "inside.bin");
    await writeFile(real, "bytes", "utf8");
    const junction = path.join(fixture.directory, "junction");
    try {
      await execFileAsync("cmd.exe", ["/c", "mklink", "/J", junction, realDirectory], {
        windowsHide: true,
      });
    } catch (error) {
      t.skip(`junction creation unavailable: ${String(error)}`);
      return;
    }
    const throughJunction = path.join(junction, "inside.bin");
    await assert.rejects(
      resolveSafeBackupTarget(throughJunction, fixture.env, {
        allowedTargets: [throughJunction],
      }),
      /symlink or junction/i,
    );
  } finally {
    // Do not follow the junction while deleting the fixture.
    await execFileAsync("cmd.exe", ["/c", "rmdir", path.join(fixture.directory, "junction")], {
      windowsHide: true,
    }).catch(() => undefined);
    await cleanup(fixture);
  }
});

test("copyFileIfExists refuses linked endpoints but copies plain files", async (t) => {
  const fixture = await makeFixture();
  try {
    const source = path.join(fixture.directory, "source.bin");
    await writeFile(source, "bytes", "utf8");
    const destination = path.join(fixture.directory, "copy.bin");
    assert.equal(await copyFileIfExists(source, destination), true);
    assert.equal(await readFile(destination, "utf8"), "bytes");

    const symbolic = path.join(fixture.directory, "source-link.bin");
    try {
      await symlink(source, symbolic, "file");
    } catch (error) {
      t.skip(`symlink creation unavailable: ${String(error)}`);
      return;
    }
    await assert.rejects(
      copyFileIfExists(symbolic, path.join(fixture.directory, "copy-link.bin")),
      /symlink/i,
    );
    const hard = path.join(fixture.directory, "source-hard.bin");
    await link(source, hard);
    await assert.rejects(
      copyFileIfExists(hard, path.join(fixture.directory, "copy-hard.bin")),
      /hardlink/i,
    );
  } finally {
    await cleanup(fixture);
  }
});

test("atomic writes leave no temporary files behind, even on failure", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.directory, "atomic.txt");
    await atomicWriteFile(target, "first");
    await atomicWriteFile(target, "second");
    assert.equal(await readFile(target, "utf8"), "second");

    const blocked = path.join(fixture.directory, "blocked");
    await mkdir(blocked);
    await assert.rejects(atomicWriteFile(blocked, "nope"));
    const temporary = (await readdir(fixture.directory)).filter((name) => name.endsWith(".tmp"));
    assert.deepEqual(temporary, []);
  } finally {
    await cleanup(fixture);
  }
});

test("corrupt state is preserved and reported instead of being reset", async () => {
  const fixture = await makeFixture();
  try {
    const statePath = getStatePath(fixture.env);
    await mkdir(path.dirname(statePath), { recursive: true });
    await writeFile(statePath, "{broken json", "utf8");

    await assert.rejects(readState(fixture.env), /Cannot read StremioX state/);
    const result = await readStateResult(fixture.env);
    assert.equal(result.status, "error");
    assert.match(result.message, /preserved/);
    const writeResult = await writeState(createEmptyState(), fixture.env);
    assert.equal(writeResult.status, "error");
    assert.equal(await readFile(statePath, "utf8"), "{broken json");
  } finally {
    await cleanup(fixture);
  }
});

test("verification rejects unsafe original paths and traversal in backup paths", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.directory, "managed.lnk");
    await writeFile(target, "original", "utf8");
    const created = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.directory],
    });
    assert.equal(created.status, "ok");
    assert.ok(created.data);
    assert.equal(resolveBackupFile("C:\\backup", "files/0"), path.win32.join("C:\\backup", "files", "0"));
    assert.equal(resolveBackupFile("C:\\backup", "../outside"), undefined);
    assert.equal(resolveBackupFile("C:\\backup", "C:\\outside"), undefined);

    const manifestPath = getManifestPath(created.data.id, fixture.env);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
      files: Array<{ originalPath: string }>;
    };
    manifest.files[0]!.originalPath = path.join(fixture.root, "elsewhere", "secret.txt");
    await writeFile(manifestPath, JSON.stringify(manifest), "utf8");

    const verification = await verifyBackup(created.data.id, { env: fixture.env });
    assert.equal(verification.valid, false);
    assert.ok(verification.issues.some((issue) => issue.includes("Unsafe original path")));
  } finally {
    await cleanup(fixture);
  }
});
