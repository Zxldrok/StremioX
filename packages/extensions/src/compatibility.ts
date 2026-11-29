import { parseVersion, parseVersionRange, satisfiesRange } from "@stremiox/core";
import type {
  ExtensionCompatibilityContext,
  ExtensionCompatibilityReport,
  ExtensionManifest,
} from "./types.js";

export function checkExtensionCompatibility(
  manifest: ExtensionManifest,
  context: ExtensionCompatibilityContext | undefined,
): ExtensionCompatibilityReport {
  const issues: string[] = [];
  let unknown = false;

  if (!context?.shellVersion) {
    issues.push("Stremio shell version is unknown");
    unknown = true;
  } else {
    const shellVersion = parseVersion(context.shellVersion);
    const shellRange = parseVersionRange(manifest.stremioShellRange);
    if (!shellVersion) {
      issues.push(`detected shell version is invalid: ${context.shellVersion}`);
      unknown = true;
    }
    if (!shellRange) issues.push(`extension shell range is invalid: ${manifest.stremioShellRange}`);
    if (shellVersion && shellRange && !satisfiesRange(shellVersion, shellRange)) {
      issues.push(
        `extension requires Stremio ${manifest.stremioShellRange}, detected ${context.shellVersion}`,
      );
    }
  }

  if (manifest.stremioUiBuild) {
    if (!context?.uiBuild) {
      issues.push("overlay UI build is unknown");
      unknown = true;
    } else if (context.uiBuild !== manifest.stremioUiBuild) {
      issues.push(
        `extension requires UI build ${manifest.stremioUiBuild}, overlay uses ${context.uiBuild}`,
      );
    }
  }

  const compatible = issues.length === 0;
  return {
    compatible,
    status: compatible ? "compatible" : unknown ? "unknown" : "incompatible",
    issues,
  };
}
