import assert from "node:assert/strict";
import test from "node:test";
import { checkThemeCompatibility } from "../src/compatibility.js";
import { parseThemeManifest } from "../src/manifest.js";

function manifest(shellRange: string) {
  return parseThemeManifest({
    schemaVersion: 1,
    id: "compat-theme",
    name: "Compatibility theme",
    version: "1.0.0",
    stremioShellRange: shellRange,
    files: { css: ["theme.css"] },
  });
}

test("theme compatibility reports unknown, incompatible and compatible separately", () => {
  const theme = manifest(">=4.4.0 <=4.5.0");
  const unknown = checkThemeCompatibility(theme, {
    version: 1,
    shellVersion: null,
    uiBuild: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.compatible, false);
  assert.match(unknown.issues.join(" "), /shell version is unknown/);

  const incompatible = checkThemeCompatibility(theme, {
    version: 1,
    shellVersion: "4.3.0",
    uiBuild: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(incompatible.status, "incompatible");
  assert.match(incompatible.issues.join(" "), /requires Stremio/);

  const compatible = checkThemeCompatibility(theme, {
    version: 1,
    shellVersion: "4.4.183",
    uiBuild: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(compatible.status, "compatible");
  assert.equal(compatible.compatible, true);
  assert.deepEqual(compatible.issues, []);
});
