import { parseVersion, parseVersionRange, satisfiesRange } from "@stremiox/core";
import type {
  ThemeCompatibilityContext,
  ThemeCompatibilityReport,
  ThemeManifest,
} from "./types.js";

export function checkThemeCompatibility(
  manifest: ThemeManifest,
  context: ThemeCompatibilityContext | undefined,
): ThemeCompatibilityReport {
  const issues: string[] = [];

  if (!context?.shellVersion) {
    issues.push("Stremio shell version is unknown");
  } else {
    const shellVersion = parseVersion(context.shellVersion);
    const shellRange = parseVersionRange(manifest.stremioShellRange);
    if (!shellVersion) issues.push(`detected shell version is invalid: ${context.shellVersion}`);
    if (!shellRange) issues.push(`theme shell range is invalid: ${manifest.stremioShellRange}`);
    if (shellVersion && shellRange && !satisfiesRange(shellVersion, shellRange)) {
      issues.push(
        `theme requires Stremio ${manifest.stremioShellRange}, detected ${context.shellVersion}`,
      );
    }
  }

  if (manifest.stremioUiBuild) {
    if (!context?.uiBuild) {
      issues.push("overlay UI build is unknown");
    } else if (context.uiBuild !== manifest.stremioUiBuild) {
      issues.push(
        `theme requires UI build ${manifest.stremioUiBuild}, overlay uses ${context.uiBuild}`,
      );
    }
  }

  return { compatible: issues.length === 0, issues };
}
