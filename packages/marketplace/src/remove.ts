import { fail, ok, type OperationResult } from "@stremiox/core";
import { uninstallExtension } from "@stremiox/extensions";
import { uninstallTheme } from "@stremiox/themes";
import { failureStatus, recordRejection } from "./install.js";
import { appendAudit, createAuditEntry, writeInstalled } from "./state.js";
import {
  type MarketplaceRemoveResult,
  type RemoveOptions,
} from "./types.js";
import { loadInstalled } from "./validation.js";

/** Removes a package exclusively through the existing theme/extension uninstall APIs. */
export async function removeFromCatalog(
  id: string,
  options: RemoveOptions = {},
): Promise<OperationResult<MarketplaceRemoveResult>> {
  const env = options.env ?? process.env;
  const source = options.source ?? "local";

  try {
    const installed = await loadInstalled(env);
    const record = installed.packages.find((item) => item.id === id);
    const digest = record?.digest ?? `none:${id}`;

    if (options.confirmed !== true) {
      await recordRejection("remove", { env, source }, {
        id,
        ...(record ? { kind: record.kind } : {}),
        digest,
        reason: "remove requires --confirm",
      });
      return fail("cancelled", "Marketplace remove requires --confirm");
    }
    if (!record) {
      await recordRejection("remove", { env, source }, {
        id,
        digest,
        reason: "not installed",
      });
      return fail("cancelled", `${id} is not installed through the marketplace`);
    }

    const result = record.kind === "theme"
      ? await uninstallTheme(id, { env })
      : await uninstallExtension(id, { env });
    if (result.status !== "ok") {
      await recordRejection("remove", { env, source }, {
        id,
        kind: record.kind,
        digest,
        reason: result.message,
        fromVersion: record.version,
      });
      return fail(result.status, result.message);
    }

    await writeInstalled({
      ...installed,
      packages: installed.packages.filter((item) => item.id !== id),
    }, env);
    await appendAudit(createAuditEntry({
      action: "remove",
      source: record.source,
      digest,
      decision: "accepted",
      id,
      kind: record.kind,
      fromVersion: record.version,
      reason: "uninstalled through package API; .trash recovery retained",
    }), env);

    return ok({
      id,
      kind: record.kind,
      version: record.version,
      recoveredAt: result.data?.recoveredAt ?? "",
      source: record.source,
      digest,
    }, `Removed ${id}@${record.version}; recovery package retained`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRejection("remove", { env, source }, {
      id,
      digest: `none:${id}`,
      reason: message,
    });
    return fail(failureStatus(error), message);
  }
}
