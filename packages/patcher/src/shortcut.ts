import path from "node:path";
import { canonicalPath, createBackup } from "@stremiox/backup";
import { fail, hashFile, isFile, ok, type OperationResult } from "@stremiox/core";
import {
  defaultCommandRunner,
  queryShortcut,
  runPowerShell,
} from "@stremiox/detector";
import { writeActivePatch } from "./active.js";
import { isStremioProcessRunning, mutationBlockReason } from "./guard.js";
import { assertBackupHashes, restoreBackupBytes } from "./internal.js";
import type {
  ApplyPatchResult,
  PatchOptions,
  PatchPlan,
  RemovePatchResult,
} from "./types.js";
import { normalizeWebUiUrl, withWebUiUrl, withoutWebUiUrl } from "./url.js";

function setArgumentsScript(shortcutPath: string, argumentsValue: string): string {
  const escapedPath = shortcutPath.replace(/'/g, "''");
  const escapedArguments = argumentsValue.replace(/'/g, "''");
  return String.raw`
& {
  $ErrorActionPreference = 'Stop'
  $ShortcutPath = '${escapedPath}'
  $ArgumentsValue = '${escapedArguments}'
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($ShortcutPath)
  $shortcut.Arguments = $ArgumentsValue
  $shortcut.Save()
}
`;
}

async function setShortcutArguments(
  shortcutPath: string,
  argumentsValue: string,
): Promise<void> {
  const output = await runPowerShell(
    setArgumentsScript(shortcutPath, argumentsValue),
    defaultCommandRunner,
  );
  if (output.exitCode !== 0) {
    throw new Error(output.stderr.trim() || `PowerShell exited with ${output.exitCode}`);
  }
}

function requireShortcut(options: PatchOptions): string | undefined {
  if (!options.shortcutPath) return "shortcut strategy requires --shortcut <path>";
  return undefined;
}

/** Keep hash-map keys aligned with the canonical paths stored in manifests. */
async function targetKey(target: string): Promise<string> {
  return (await canonicalPath(path.win32.resolve(target))).toLowerCase();
}

export async function applyShortcutArguments(
  options: PatchOptions,
): Promise<OperationResult<ApplyPatchResult>> {
  const env = options.env ?? process.env;
  const blocked = await mutationBlockReason(options);
  if (blocked) return fail("cancelled", blocked);

  const missing = requireShortcut(options);
  if (missing) return fail("incompatible", missing);
  const shortcutPath = path.win32.resolve(options.shortcutPath ?? "");
  const policy = { allowedTargets: [shortcutPath] };
  const key = await targetKey(shortcutPath);

  const url = normalizeWebUiUrl(options.webuiUrl);
  if (!url) {
    return fail("incompatible", "webui-url must be an http(s) URL on 127.0.0.1 or localhost");
  }
  if (!(await isFile(shortcutPath))) {
    return fail("error", `Shortcut not found: ${shortcutPath}`);
  }

  const before = await queryShortcut(shortcutPath, defaultCommandRunner);
  const targetPath = before.targetPath ?? "";
  if (path.win32.basename(targetPath).toLowerCase() !== "stremio.exe") {
    return fail("incompatible", `Shortcut does not target stremio.exe: ${targetPath}`);
  }

  const previousArguments = before.arguments ?? "";
  const nextArguments = withWebUiUrl(previousArguments, url);

  const backup = await createBackup({
    env,
    targets: [shortcutPath],
    label: "pre-patch:shortcut-arguments",
    stremioVersion: options.installation.version,
    installationId: options.installation.installationId,
    ...policy,
  });
  if (backup.status !== "ok" || !backup.data) {
    return fail("error", `Backup failed: ${backup.message}`);
  }

  const previousHash = await hashFile(shortcutPath);
  const plan: PatchPlan = {
    strategyId: "shortcut-arguments",
    createdAt: (options.now ?? new Date()).toISOString(),
    webuiUrl: url,
    targets: [
      {
        path: shortcutPath,
        action: "replace",
        backupId: backup.data.id,
        previousHash,
      },
    ],
    metadata: {
      shortcutPath,
      targetPath,
      previousArguments,
      nextArguments,
    },
  };

  try {
    await setShortcutArguments(shortcutPath, nextArguments);
    const after = await queryShortcut(shortcutPath, defaultCommandRunner);
    if ((after.arguments ?? "") !== nextArguments) {
      throw new Error("Shortcut argument verification failed");
    }
    await writeActivePatch(plan, env);
    return ok({ plan, backupIds: [backup.data.id] }, "Shortcut arguments applied");
  } catch (error) {
    const appliedHash = (await isFile(shortcutPath)) ? await hashFile(shortcutPath) : undefined;
    const rollbackErrors: string[] = [];
    try {
      if (await isStremioProcessRunning({ processRunning: options.processRunning })) {
        throw new Error("Close Stremio before rolling back a patch");
      }
      if (appliedHash === previousHash && appliedHash !== undefined) {
        // Nothing changed on disk; no rollback write is needed.
      } else {
        await restoreBackupBytes(backup.data.id, env, {
          ...policy,
          processRunning: options.processRunning,
          expectedCurrentHashes: appliedHash ? { [key]: appliedHash } : {},
          expectedHashes: { [key]: previousHash },
        });
      }
    } catch (rollbackError) {
      rollbackErrors.push(
        rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
      );
    }
    if (rollbackErrors.length > 0) {
      return fail(
        "restoration-required",
        `Apply failed: ${
          error instanceof Error ? error.message : String(error)
        }. Rollback failed: ${rollbackErrors.join("; ")}`,
      );
    }
    return fail("error", error instanceof Error ? error.message : String(error));
  }
}

export interface RemoveShortcutArgumentsOptions {
  env?: NodeJS.ProcessEnv;
  confirmed?: boolean;
  processRunning?: () => Promise<boolean>;
}

export async function removeShortcutArguments(
  plan: PatchPlan,
  options: RemoveShortcutArgumentsOptions = {},
): Promise<OperationResult<RemovePatchResult>> {
  const env = options.env ?? process.env;
  const blocked = await mutationBlockReason(options);
  if (blocked) return fail("cancelled", blocked);

  const shortcutPath = path.win32.resolve(plan.metadata.shortcutPath ?? "");
  if (!shortcutPath || !(await isFile(shortcutPath))) {
    return fail("error", `Shortcut not found: ${shortcutPath}`);
  }
  const policy = { allowedTargets: [shortcutPath] };
  const key = await targetKey(shortcutPath);
  const patchTarget = plan.targets[0];

  if (patchTarget?.backupId && patchTarget.previousHash) {
    try {
      await assertBackupHashes(
        patchTarget.backupId,
        { [key]: patchTarget.previousHash },
        env,
        policy,
      );
    } catch (error) {
      return fail("error", `Cannot verify previousHash: ${
        error instanceof Error ? error.message : String(error)
      }`);
    }
  }

  const before = await queryShortcut(shortcutPath, defaultCommandRunner);
  const restoredArguments = plan.metadata.previousArguments ?? withoutWebUiUrl(before.arguments ?? "");
  const currentHash = await hashFile(shortcutPath);

  const safety = await createBackup({
    env,
    targets: [shortcutPath],
    label: "pre-remove:shortcut-arguments",
    ...policy,
  });
  if (safety.status !== "ok" || !safety.data) {
    return fail("error", `Safety backup failed: ${safety.message}`);
  }

  try {
    if (await isStremioProcessRunning({ processRunning: options.processRunning })) {
      throw new Error("Close Stremio before removing a patch");
    }
    await setShortcutArguments(shortcutPath, restoredArguments);
    const after = await queryShortcut(shortcutPath, defaultCommandRunner);
    if ((after.arguments ?? "") !== restoredArguments) {
      throw new Error("Shortcut argument verification failed");
    }
    return ok(
      {
        removed: [],
        restored: [shortcutPath],
        backupIds: [safety.data.id],
      },
      "Shortcut arguments restored",
    );
  } catch (error) {
    const rollbackErrors: string[] = [];
    try {
      if (await isStremioProcessRunning({ processRunning: options.processRunning })) {
        throw new Error("Close Stremio before rolling back a patch removal");
      }
      await restoreBackupBytes(safety.data.id, env, {
        ...policy,
        processRunning: options.processRunning,
        expectedHashes: { [key]: currentHash },
      });
      if ((await hashFile(shortcutPath)) !== currentHash) {
        throw new Error("Rollback hash verification failed");
      }
    } catch (rollbackError) {
      rollbackErrors.push(
        rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
      );
    }
    const suffix =
      rollbackErrors.length > 0
        ? ` Rollback failed: ${rollbackErrors.join("; ")}`
        : " Rolled back from the pre-remove safety backup.";
    return fail(
      "restoration-required",
      `Remove failed: ${error instanceof Error ? error.message : String(error)}.${suffix}`,
    );
  }
}
