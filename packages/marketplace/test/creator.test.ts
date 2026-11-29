import assert from "node:assert/strict";
import { atomicWriteJson, readJsonFile } from "@stremiox/core";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  CREATOR_MANIFEST_FILE,
  getCreatorInfo,
  parseCreatorManifest,
  parseLocalCatalog,
  parseMarketplaceEntry,
  validateCreatorProject,
  writeCreatorTemplate,
} from "../src/index.js";
import { cleanup, makeRoot } from "./helpers.js";

const RAW_BASE = "https://raw.githubusercontent.com/example/creator/v1.0.0/";

async function template(root: string, kind: "theme" | "extension"): Promise<string> {
  const directory = path.join(root, `${kind}-project`);
  await writeCreatorTemplate(directory, {
    kind,
    id: `sample-${kind}`,
    name: `Sample ${kind}`,
    author: "Example Creator",
    authorUrl: "https://github.com/example",
    repository: "https://github.com/example/creator",
  });
  return directory;
}

test("official templates validate into real catalog entries", async () => {
  const root = await makeRoot("stremiox-creator-valid-");
  try {
    for (const kind of ["theme", "extension"] as const) {
      const directory = await template(root, kind);
      const result = await validateCreatorProject(directory, {
        rawBaseUrl: RAW_BASE,
        validation: {
          status: "validated",
          validatedAt: "2026-11-29T00:00:00.000Z",
          checks: ["manifest", "sha256", "compatibility", "permissions"],
        },
      });
      assert.equal(result.entry.kind, kind);
      assert.equal(result.entry.validation?.status, "validated");
      assert.deepEqual(Object.keys(result.entry.files ?? {}).sort(), result.files);
      for (const [relative, url] of Object.entries(result.entry.files ?? {})) {
        assert.equal(url, `${RAW_BASE}${relative}`);
      }
      const parsed = parseMarketplaceEntry(result.entry, 0);
      assert.equal(parsed.id, `sample-${kind}`);
      assert.equal(parsed.repository, "https://github.com/example/creator");
      assert.equal(parsed.authorUrl, "https://github.com/example");
      assert.deepEqual(parsed.permissions ?? [], kind === "extension" ? ["notice"] : []);
      const catalog = parseLocalCatalog({
        version: 1,
        name: "PR catalog",
        updatedAt: "2026-11-29T00:00:00.000Z",
        entries: [result.entry],
      });
      assert.equal(catalog.entries.length, 1);
    }
  } finally {
    await cleanup(root);
  }
});

test("creator project validation rejects tampered bytes before publication", async () => {
  const root = await makeRoot("stremiox-creator-tamper-");
  try {
    const directory = await template(root, "theme");
    for (const [rawBaseUrl, expected] of [
      ["https://github.com/example/creator/v1.0.0/", /raw\.githubusercontent\.com/],
      ["https://raw.githubusercontent.com/example/creator/main/", /version tag matching/],
      ["https://raw.githubusercontent.com:8443/example/creator/v1.0.0/", /raw\.githubusercontent\.com/],
      ["https://raw.githubusercontent.com/example/creator/v1.0.0/?ref=main", /query strings/],
    ] as const) {
      await assert.rejects(
        validateCreatorProject(directory, { rawBaseUrl }),
        expected,
      );
    }
    await writeFile(path.join(directory, "theme.css"), "html { --changed: 1; }\n");
    await assert.rejects(
      validateCreatorProject(directory, { rawBaseUrl: RAW_BASE }),
      /SHA-256 mismatch: theme\.css/,
    );
  } finally {
    await cleanup(root);
  }
});

test("creator manifest rejects unsafe permissions, URLs and extension source", async () => {
  const root = await makeRoot("stremiox-creator-unsafe-");
  try {
    const directory = await template(root, "extension");
    const manifestPath = path.join(directory, CREATOR_MANIFEST_FILE);
    const manifest = await readJsonFile<Record<string, unknown>>(manifestPath);
    await atomicWriteJson(manifestPath, { ...manifest, permissions: ["network"] });
    await assert.rejects(
      validateCreatorProject(directory, { rawBaseUrl: RAW_BASE }),
      /unsupported permission|must match manifest\.json/,
    );

    await atomicWriteJson(manifestPath, { ...manifest, repository: "https://example.invalid/repo" });
    assert.throws(
      () => parseCreatorManifest({ ...manifest, repository: "https://example.invalid/repo" }),
      /must point to github\.com/,
    );

    await atomicWriteJson(manifestPath, manifest);
    await writeFile(
      path.join(directory, "main.js"),
      "export function init() { return fetch('https://example.invalid'); }\n",
    );
    await assert.rejects(
      validateCreatorProject(directory, { rawBaseUrl: RAW_BASE }),
      /SHA-256 mismatch|unsafe extension source/,
    );
  } finally {
    await cleanup(root);
  }
});

test("creator resources stay credential-free and backward-compatible", async () => {
  const root = await makeRoot("stremiox-creator-info-");
  try {
    const directory = await template(root, "theme");
    const info = getCreatorInfo();
    assert.equal(info.manifestFile, CREATOR_MANIFEST_FILE);
    assert.deepEqual(info.kinds, ["theme", "extension"]);
    assert.deepEqual(info.extensionPermissions, ["badge", "notice", "style-css"]);
    assert.match(info.links.submit, /github\.com\/Zxldrok\/StremioX-Marketplace\/pulls/);
    const generated = await readFile(path.join(directory, CREATOR_MANIFEST_FILE), "utf8");
    assert.ok(!/(token|password|client_secret)/i.test(generated));

    const legacy = parseMarketplaceEntry({
      kind: "theme",
      id: "legacy-entry",
      name: "Legacy",
      version: "1.0.0",
      author: "Tester",
      description: "Old catalog schema",
      publisher: null,
      license: null,
      homepage: null,
      category: null,
      changelog: null,
      publishedAt: "2026-01-01T00:00:00.000Z",
      size: 0,
      trust: "local",
      screenshots: [],
      integrity: { "manifest.json": "0".repeat(64) },
      compatibility: { stremioShellRange: "*", stremioUiBuild: null, serverHash: null },
      dependencies: [],
      source: "packages/theme/legacy-entry@1.0.0",
      localDirectory: null,
    }, 0);
    assert.equal(legacy.homepage, null);
    assert.equal(legacy.features, undefined);
    assert.equal(legacy.validation, undefined);
    const legacyHomepage = parseMarketplaceEntry({ ...legacy, homepage: "community.example" }, 0);
    assert.equal(legacyHomepage.homepage, "community.example");
  } finally {
    await cleanup(root);
  }
});
