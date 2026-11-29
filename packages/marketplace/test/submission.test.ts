import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  parseRawBase,
  validateSubmissionFile,
  workflowUrlFromEnv,
} from "../../../tools/validate-creator-submission.mjs";
import { buildCommunityCatalog } from "../../../tools/build-community-catalog.mjs";
import { writeCreatorTemplate } from "../src/index.js";
import { cleanup, makeRoot } from "./helpers.js";

const RAW_BASE = "https://raw.githubusercontent.com/example/creator/v1.0.0/";
const ID = "submitted-theme";
const VERSION = "1.0.0";

interface Fixture {
  root: string;
  project: string;
  submission: string;
  catalog: string;
  fetcher: (url: string) => Promise<Uint8Array>;
}

async function fixture(root: string): Promise<Fixture> {
  const project = path.join(root, "project");
  await writeCreatorTemplate(project, {
    kind: "theme",
    id: ID,
    name: "Submitted Theme",
    author: "Example Creator",
    authorUrl: "https://github.com/example",
    repository: "https://github.com/example/creator",
  });
  const catalogDirectory = path.join(root, "catalog");
  const submissionsDirectory = path.join(root, "submissions");
  await mkdir(catalogDirectory, { recursive: true });
  await mkdir(submissionsDirectory, { recursive: true });
  const catalog = path.join(catalogDirectory, "catalog.unsigned.json");
  const submission = path.join(submissionsDirectory, `${ID}@${VERSION}.json`);
  await writeFile(catalog, `${JSON.stringify({
    version: 1,
    name: "Test catalog",
    updatedAt: "2026-11-29T00:00:00.000Z",
    entries: [],
  }, null, 2)}\n`);
  await writeFile(submission, `${JSON.stringify({
    schemaVersion: 1,
    id: ID,
    version: VERSION,
    rawBaseUrl: RAW_BASE,
  }, null, 2)}\n`);
  const basePath = new URL(RAW_BASE).pathname.replace(/\/$/, "");
  const fetcher = async (url: string): Promise<Uint8Array> => {
    const pathname = new URL(url).pathname;
    if (!pathname.startsWith(`${basePath}/`)) throw new Error(`Unexpected fetch: ${url}`);
    const relative = pathname.slice(basePath.length + 1);
    return new Uint8Array(await readFile(path.join(project, ...relative.split("/"))));
  };
  return { root, project, submission, catalog, fetcher };
}

test("creator submissions validate real GitHub-pinned package bytes", async () => {
  const root = await makeRoot("stremiox-submission-valid-");
  try {
    const setup = await fixture(root);
    const result = await validateSubmissionFile(setup.submission, {
      root,
      catalogPath: setup.catalog,
      fetcher: setup.fetcher,
      now: "2026-11-29T12:00:00.000Z",
      workflowUrl: "https://github.com/Zxldrok/StremioX-Marketplace/actions/runs/1",
    });
    assert.equal(result.kind, "theme");
    assert.equal(result.id, ID);
    assert.equal(result.version, VERSION);
    assert.equal(result.entry.validation?.status, "validated");
    assert.equal(result.entry.validation?.validatedAt, "2026-11-29T12:00:00.000Z");
    assert.deepEqual(result.files.sort(), [
      "manifest.json",
      "screenshots/preview.svg",
      "theme.css",
    ]);
    assert.equal(result.entry.files?.["theme.css"], `${RAW_BASE}theme.css`);
    assert.equal(result.entry.repository, "https://github.com/example/creator");
    assert.match(result.entry.integrity["manifest.json"], /^[a-f0-9]{64}$/);
  } finally {
    await cleanup(root);
  }
});

test("creator submissions reject tampered bytes and mutable refs", async () => {
  const root = await makeRoot("stremiox-submission-reject-");
  try {
    const setup = await fixture(root);
    await writeFile(path.join(setup.project, "theme.css"), "html { --tampered: 1; }\n");
    await assert.rejects(
      validateSubmissionFile(setup.submission, {
        root,
        catalogPath: setup.catalog,
        fetcher: setup.fetcher,
      }),
      /SHA-256 mismatch while fetching: theme\.css/,
    );

    await writeFile(setup.submission, `${JSON.stringify({
      schemaVersion: 1,
      id: ID,
      version: VERSION,
      rawBaseUrl: "https://raw.githubusercontent.com/example/creator/main/",
    })}\n`);
    await assert.rejects(
      validateSubmissionFile(setup.submission, {
        root,
        catalogPath: setup.catalog,
        fetcher: setup.fetcher,
      }),
      /immutable ref|version tag matching/,
    );

    await writeFile(setup.submission, `${JSON.stringify({
      schemaVersion: 1,
      id: ID,
      version: VERSION,
      rawBaseUrl: RAW_BASE,
      trust: "verified",
      featured: true,
    })}\n`);
    await assert.rejects(
      validateSubmissionFile(setup.submission, {
        root,
        catalogPath: setup.catalog,
        fetcher: setup.fetcher,
      }),
      /disallowed field: trust/,
    );
  } finally {
    await cleanup(root);
  }
});

test("creator submissions reject duplicate or older published versions", async () => {
  const root = await makeRoot("stremiox-submission-duplicate-");
  try {
    const setup = await fixture(root);
    const result = await validateSubmissionFile(setup.submission, {
      root,
      catalogPath: setup.catalog,
      fetcher: setup.fetcher,
    });
    await writeFile(setup.catalog, `${JSON.stringify({
      version: 1,
      name: "Test catalog",
      updatedAt: "2026-11-29T00:00:00.000Z",
      entries: [result.entry],
    }, null, 2)}\n`);
    await assert.rejects(
      validateSubmissionFile(setup.submission, {
        root,
        catalogPath: setup.catalog,
        fetcher: setup.fetcher,
      }),
      /duplicate catalog entry/,
    );
  } finally {
    await cleanup(root);
  }
});

test("immutable GitHub base accepts version tags and commit SHAs only", () => {
  const tag = parseRawBase(RAW_BASE, VERSION);
  assert.equal(tag.baseUrl, RAW_BASE);
  assert.equal(tag.repositoryUrl, "https://github.com/example/creator");
  const commit = parseRawBase(
    "https://raw.githubusercontent.com/example/creator/0123456789abcdef0123456789abcdef01234567/subdir/",
    VERSION,
  );
  assert.equal(commit.ref, "0123456789abcdef0123456789abcdef01234567");
  assert.deepEqual(commit.subpath, ["subdir"]);
  const uppercase = parseRawBase(
    "https://raw.githubusercontent.com/example/creator/ABCDEF0123456789ABCDEF0123456789ABCDEF01/",
    VERSION,
  );
  assert.equal(uppercase.ref, "abcdef0123456789abcdef0123456789abcdef01");
  assert.match(uppercase.baseUrl, /\/abcdef0123456789abcdef0123456789abcdef01\/$/);
  assert.throws(
    () => parseRawBase("https://raw.githubusercontent.com/example/creator/main/", VERSION),
    /version tag matching/,
  );
  assert.throws(
    () => parseRawBase("https://example.invalid/example/creator/v1.0.0/", VERSION),
    /raw\.githubusercontent\.com/,
  );
});

test("community catalogs are generated from the signed baseline and curation", async () => {
  const root = await makeRoot("stremiox-catalog-build-");
  try {
    const setup = await fixture(root);
    const validated = await validateSubmissionFile(setup.submission, {
      root,
      catalogPath: setup.catalog,
      fetcher: setup.fetcher,
    });
    const baselinePath = path.join(root, "catalog", "baseline.json");
    const curationPath = path.join(root, "catalog", "curation.json");
    const outputPath = path.join(root, "catalog", "generated.json");
    await writeFile(baselinePath, `${JSON.stringify({
      version: 1,
      name: "Published catalog",
      updatedAt: "2026-01-01T00:00:00.000Z",
      entries: [{ ...validated.entry, version: "0.9.0", featured: true }],
    }, null, 2)}\n`);
    await writeFile(curationPath, `${JSON.stringify({
      schemaVersion: 1,
      featured: [`theme/${ID}@${VERSION}`],
    }, null, 2)}\n`);

    const workflowUrl = workflowUrlFromEnv({
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_REPOSITORY: "Zxldrok/StremioX-Marketplace",
      GITHUB_RUN_ID: "42",
    });
    const result = await buildCommunityCatalog({
      root,
      baselinePath,
      curationPath,
      outputPath,
      fetcher: setup.fetcher,
      updatedAt: "2026-11-29T18:00:00.000Z",
      workflowUrl,
    });
    const document = JSON.parse(await readFile(outputPath, "utf8"));
    assert.equal(result.entries.length, 1);
    assert.equal(document.entries.length, 1);
    assert.equal(document.entries[0].version, VERSION);
    assert.equal(document.entries[0].featured, true);
    assert.equal(document.entries[0].validation.status, "validated");
    assert.equal(
      document.entries[0].validation.workflowUrl,
      "https://github.com/Zxldrok/StremioX-Marketplace/actions/runs/42",
    );
    assert.equal(document.updatedAt, "2026-11-29T18:00:00.000Z");

    await writeFile(curationPath, `${JSON.stringify({
      schemaVersion: 1,
      featured: ["theme/missing@1.0.0"],
    }, null, 2)}\n`);
    await assert.rejects(
      buildCommunityCatalog({
        root,
        baselinePath,
        curationPath,
        outputPath,
        fetcher: setup.fetcher,
      }),
      /unknown entry: theme\/missing@1\.0\.0/,
    );
  } finally {
    await cleanup(root);
  }
});
