import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBackup } from "../src/create.js";
import { listBackups } from "../src/list.js";
import { getBackupDirectory, getManifestPath } from "../src/paths.js";
import { restoreBackup } from "../src/restore.js";
import { loadBackupManifest, verifyBackup } from "../src/verify.js";

interface Fixture {
  root: string;
  env: NodeJS.ProcessEnv;
  targetsDirectory: string;
}

async function makeFixture(): Promise<Fixture> {
  // Canonicalise the fixture root: Windows runners may expose TEMP as an 8.3
  // short path while realpath() returns the long form.
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "stremiox-backup-test-")));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APPDATA: path.join(root, "appdata"),
  };
  const targetsDirectory = path.join(root, "targets");
  await mkdir(targetsDirectory, { recursive: true });
  return { root, env, targetsDirectory };
}

async function cleanup(fixture: Fixture): Promise<void> {
  await rm(fixture.root, { recursive: true, force: true });
}

test("creates a verified immutable backup", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.targetsDirectory, "shortcut.lnk");
    await writeFile(target, "original shortcut", "utf8");

    const result = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.targetsDirectory],
      label: "unit test",
      stremioVersion: "4.4.181",
    });

    assert.equal(result.status, "ok");
    assert.ok(result.data);
    assert.equal(result.data.files.length, 1);
    assert.equal(result.data.stremioVersion, "4.4.181");

    const verification = await verifyBackup(result.data.id, {
      env: fixture.env,
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(verification.valid, true);
    assert.deepEqual(verification.issues, []);
    assert.equal(await readFile(target, "utf8"), "original shortcut");
  } finally {
    await cleanup(fixture);
  }
});

test("refuses to back up Stremio user data", async () => {
  const fixture = await makeFixture();
  try {
    const forbiddenDirectory = path.join(fixture.env.APPDATA ?? "", "stremio");
    await mkdir(forbiddenDirectory, { recursive: true });
    const forbidden = path.join(forbiddenDirectory, "settings.json");
    await writeFile(forbidden, "private data", "utf8");

    const result = await createBackup({
      env: fixture.env,
      targets: [forbidden],
      allowedRoots: [forbiddenDirectory],
    });

    assert.equal(result.status, "error");
    assert.match(result.message, /Refusing to back up/);
  } finally {
    await cleanup(fixture);
  }
});

test("detects tampering with backed-up bytes", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.targetsDirectory, "launcher.txt");
    await writeFile(target, "original", "utf8");

    const result = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(result.status, "ok");
    assert.ok(result.data);

    const record = result.data.files[0];
    assert.ok(record);
    const backupFile = path.join(
      getBackupDirectory(result.data.id, fixture.env),
      ...record.backupPath.split("/"),
    );
    await writeFile(backupFile, "tampered", "utf8");

    const verification = await verifyBackup(result.data.id, {
      env: fixture.env,
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(verification.valid, false);
    assert.ok(verification.issues.some((issue) => issue.includes("Backup hash mismatch")));
  } finally {
    await cleanup(fixture);
  }
});

test("restores a backup and creates a safety backup first", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.targetsDirectory, "shortcut.lnk");
    await writeFile(target, "original", "utf8");

    const created = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(created.status, "ok");
    assert.ok(created.data);

    await writeFile(target, "changed by test", "utf8");
    const restored = await restoreBackup(created.data.id, {
      env: fixture.env,
      allowedRoots: [fixture.targetsDirectory],
      confirmed: true,
      processRunning: async () => false,
    });

    assert.equal(restored.status, "ok");
    assert.ok(restored.data);
    assert.equal(await readFile(target, "utf8"), "original");

    const backups = await listBackups({ env: fixture.env });
    assert.equal(backups.length, 2);

    const safetyManifest = await loadBackupManifest(restored.data.safetyBackupId, {
      env: fixture.env,
    });
    assert.equal(safetyManifest.restoreOf, created.data.id);
    assert.equal(await readFile(getManifestPath(created.data.id, fixture.env), "utf8").then(JSON.parse).then((manifest: { id: string }) => manifest.id), created.data.id);
  } finally {
    await cleanup(fixture);
  }
});

test("restore requires explicit confirmation", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.targetsDirectory, "shortcut.lnk");
    await writeFile(target, "original", "utf8");
    const created = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(created.status, "ok");
    assert.ok(created.data);

    await writeFile(target, "changed", "utf8");
    const result = await restoreBackup(created.data.id, {
      env: fixture.env,
      allowedRoots: [fixture.targetsDirectory],
      confirmed: false,
      processRunning: async () => false,
    });

    assert.equal(result.status, "cancelled");
    assert.equal(await readFile(target, "utf8"), "changed");
    assert.equal((await listBackups({ env: fixture.env })).length, 1);
  } finally {
    await cleanup(fixture);
  }
});

test("restore re-checks the process immediately before writing", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.targetsDirectory, "shortcut.lnk");
    await writeFile(target, "original", "utf8");
    const created = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(created.status, "ok");
    assert.ok(created.data);

    await writeFile(target, "changed", "utf8");
    let checks = 0;
    const result = await restoreBackup(created.data.id, {
      env: fixture.env,
      allowedRoots: [fixture.targetsDirectory],
      confirmed: true,
      processRunning: async () => {
        checks += 1;
        return checks > 1;
      },
    });

    assert.ok(checks >= 2);
    assert.equal(result.status, "restoration-required");
    assert.match(result.message, /Close Stremio/);
    assert.equal(await readFile(target, "utf8"), "changed");
  } finally {
    await cleanup(fixture);
  }
});

test("restore refuses while Stremio is running", async () => {
  const fixture = await makeFixture();
  try {
    const target = path.join(fixture.targetsDirectory, "shortcut.lnk");
    await writeFile(target, "original", "utf8");
    const created = await createBackup({
      env: fixture.env,
      targets: [target],
      allowedRoots: [fixture.targetsDirectory],
    });
    assert.equal(created.status, "ok");
    assert.ok(created.data);

    await writeFile(target, "changed", "utf8");
    const result = await restoreBackup(created.data.id, {
      env: fixture.env,
      allowedRoots: [fixture.targetsDirectory],
      confirmed: true,
      processRunning: async () => true,
    });

    assert.equal(result.status, "error");
    assert.match(result.message, /Close Stremio/);
    assert.equal(await readFile(target, "utf8"), "changed");
    assert.equal((await listBackups({ env: fixture.env })).length, 1);
  } finally {
    await cleanup(fixture);
  }
});
