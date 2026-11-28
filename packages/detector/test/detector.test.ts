import assert from "node:assert/strict";
import test from "node:test";
import { detectStremioInstallation } from "../src/detect.js";
import {
  candidateRootsFromRegistry,
  installRootFromUninstallString,
  parseRegistryEntries,
} from "../src/registry.js";
import { parseShortcutInfo } from "../src/shortcut.js";
import type { CommandRunner } from "../src/types.js";
import { parseVersionInfo } from "../src/versioninfo.js";
import { installationPathsFromRoot, validateInstallationPaths } from "../src/validation.js";

const registryJson = JSON.stringify([
  {
    PSPath: "Microsoft.PowerShell.Core\\Registry::HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Stremio",
    DisplayName: "Stremio",
    DisplayVersion: "4.4.181",
    Publisher: "Smart Code Ltd",
    InstallLocation: "",
    UninstallString: "C:\\StremioTest\\Uninstall.exe",
  },
]);

test("parses registry entries from PowerShell JSON", () => {
  const entries = parseRegistryEntries(registryJson);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.keyPath, "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Stremio");
  assert.equal(entries[0]?.displayVersion, "4.4.181");
  assert.deepEqual(candidateRootsFromRegistry(entries), ["C:\\StremioTest"]);
});

test("derives install root from uninstall string", () => {
  assert.equal(
    installRootFromUninstallString('"C:\\Program Files\\Stremio\\Uninstall.exe" /S'),
    "C:\\Program Files\\Stremio",
  );
});

test("parses version info and shortcut JSON", () => {
  const info = parseVersionInfo(
    JSON.stringify({
      FileVersion: "4.4.181",
      ProductVersion: "4.4.181",
      ProductName: "Stremio",
      CompanyName: "Smart Code Ltd",
    }),
  );
  assert.equal(info?.fileVersion, "4.4.181");

  const shortcut = parseShortcutInfo(
    JSON.stringify({ TargetPath: "C:\\StremioTest\\stremio.exe", Arguments: "" }),
    "C:\\Shortcut.lnk",
  );
  assert.equal(shortcut.targetPath, "C:\\StremioTest\\stremio.exe");
  assert.equal(shortcut.arguments, undefined);
});

test("validates required installation files", async () => {
  const paths = installationPathsFromRoot("C:\\StremioTest");
  const result = await validateInstallationPaths("C:\\StremioTest", async (target) =>
    [paths.executablePath, paths.serverPath].includes(target),
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ["runtimePath"]);
});

test("detects a valid installation from an injected registry fixture", async () => {
  const runner: CommandRunner = async (_command, args) => {
    const script = args[args.length - 1] ?? "";
    if (script.includes("Get-ItemProperty")) {
      return { stdout: registryJson, stderr: "", exitCode: 0 };
    }
    if (script.includes("Get-Item -LiteralPath")) {
      return {
        stdout: JSON.stringify({
          FileVersion: "4.4.181",
          ProductVersion: "4.4.181",
          ProductName: "Stremio",
          CompanyName: "Smart Code Ltd",
          FileDescription: "Freedom to Stream",
        }),
        stderr: "",
        exitCode: 0,
      };
    }
    return { stdout: "", stderr: "", exitCode: 1 };
  };

  const result = await detectStremioInstallation({
    runner,
    shortcutPaths: [],
    knownRoots: [],
    fileExists: async () => true,
  });

  assert.equal(result.status, "found");
  assert.equal(result.installation?.version, "4.4.181");
  assert.equal(result.installation?.publisher, "Smart Code Ltd");
  assert.equal(result.installation?.confidence, "registry-validated");
  assert.ok(result.installation?.sources.includes("registry:uninstall-string"));
});
