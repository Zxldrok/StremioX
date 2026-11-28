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

  if (!context?.shellVersion) {
    issues.push("Stremio shell version is unknown");
  } else {
    const shellVersion = parseVersion(context.shellVersion);
    const shellRange = parseVersionRange(manifest.stremioShellRange);
    if (!shellVersion) issues.push(`detected shell version is invalid: ${context.shellVersion}`);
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
    } else if (context.uiBuild !== manifest.stremioUiBuild) {
      issues.push(
        `extension requires UI build ${manifest.stremioUiBuild}, overlay uses ${context.uiBuild}`,
      );
    }
  }

  return { compatible: issues.length === 0, issues };
}
