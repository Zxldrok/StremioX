// Creates a local marketplace fixture inside an isolated APPDATA for test.bat.
// Requires STREMIOX_SMOKE=1 so it can never be run by accident against real state.
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.env.STREMIOX_SMOKE !== "1") {
  throw new Error("Refusing to create a fixture unless STREMIOX_SMOKE=1");
}
const appData = process.env.APPDATA;
if (!appData || !path.basename(appData).toLowerCase().startsWith("appdata")) {
  throw new Error("Refusing to create a fixture outside an isolated APPDATA");
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const home = path.join(appData, "StremioX", "marketplace");
const example = path.join(repo, "examples", "themes", "violet-accent");
const screenshot = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const versions = ["1.0.0", "1.0.1"];
const entries = [];

for (const version of versions) {
  const dir = path.join(home, "packages", "theme", `violet-accent@${version}`);
  await mkdir(path.join(dir, "screenshots"), { recursive: true });
  await cp(path.join(example, "theme.css"), path.join(dir, "theme.css"));
  await writeFile(path.join(dir, "screenshots", "preview.png"), screenshot);
  const manifest = {
    schemaVersion: 1,
    id: "violet-accent",
    name: "Violet Accent",
    version,
    author: "StremioX example",
    description: "Isolated marketplace smoke fixture for Stremio 4.4.181.",
    stremioShellRange: ">=4.4.0 <=4.4.181",
    stremioUiBuild: "d81e11",
    files: { css: ["theme.css"] },
    requires: [],
  };
  await writeFile(path.join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  const files = ["theme.css", "screenshots/preview.png"];
  const integrity = {};
  let size = 0;
  for (const file of files) {
    const bytes = await readFile(path.join(dir, ...file.split("/")));
    integrity[file] = createHash("sha256").update(bytes).digest("hex");
    size += bytes.length;
  }

  entries.push({
    kind: "theme",
    id: "violet-accent",
    name: "Violet Accent",
    version,
    author: "StremioX example",
    description: "Isolated marketplace smoke fixture for Stremio 4.4.181.",
    publisher: "StremioX",
    license: "MIT",
    homepage: "https://example.invalid/violet-accent",
    category: "appearance",
    changelog: `Release ${version}`,
    publishedAt: "2026-11-29T00:00:00.000Z",
    size,
    trust: "local",
    screenshots: ["screenshots/preview.png"],
    integrity,
    compatibility: {
      stremioShellRange: ">=4.4.0 <=4.4.181",
      stremioUiBuild: "d81e11",
      serverHash: null,
    },
    dependencies: [],
    source: `packages/theme/violet-accent@${version}`,
    localDirectory: null,
  });
}

await mkdir(path.join(home, "catalogs"), { recursive: true });
const catalog = {
  version: 1,
  name: "StremioX isolated smoke catalog",
  updatedAt: "2026-11-29T00:00:00.000Z",
  entries,
};
await writeFile(path.join(home, "catalogs", "local.json"), `${JSON.stringify(catalog, null, 2)}\n`);
await writeFile(
  path.join(home, "installed.json"),
  `${JSON.stringify(
    {
      version: 1,
      context: {
        version: 1,
        shellVersion: "4.4.181",
        uiBuild: "d81e11",
        updatedAt: "2026-11-29T00:00:00.000Z",
      },
      packages: [],
    },
    null,
    2,
  )}\n`,
);
console.log("MARKETPLACE_SMOKE_SETUP_OK");
