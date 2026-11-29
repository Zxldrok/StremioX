import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertSafeRelativePath,
  assertSafeSourceUrl,
  buildCatalogEntryFromCreatorManifest,
  isRecord,
  parseCreatorManifest,
  parseCreatorRawBase,
  parseLocalCatalog,
  parseMarketplaceEntry,
  readText,
  validateCreatorProject,
} from "../packages/marketplace/dist/index.js";

const SCHEMA_VERSION = 1;
const MAX_SUBMISSION_BYTES = 16 * 1024;
const MAX_FILES = 32;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SUBMISSION_KEYS = new Set(["schemaVersion", "id", "version", "rawBaseUrl"]);
const CATALOG_CANDIDATES = [
  "catalog/catalog.json",
  "catalog/catalog.unsigned.json",
  "marketplace/community/catalog.json",
  "marketplace/community/catalog.unsigned.json",
];

const HELP = `Usage: node tools/validate-creator-submission.mjs <submission.json> [options]
       node tools/validate-creator-submission.mjs --all [options]

Options:
  --all                 Validate every submissions/*.json file in --root
  --root <directory>    Repository root containing submissions/ (default: cwd)
  --baseline <file>     Published catalog used for duplicate/version checks
  --catalog <file>      Alias for --baseline (legacy)
  --json                Emit a single JSON result
  --help                Show this help

A submission is submissions/<id>@<version>.json:
{
  "schemaVersion": 1,
  "id": "my-theme",
  "version": "1.0.0",
  "rawBaseUrl": "https://raw.githubusercontent.com/OWNER/REPO/v1.0.0"
}
`;

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseArgs(argv) {
  const result = {
    all: false,
    root: process.cwd(),
    baselinePath: undefined,
    catalogPath: undefined,
    json: false,
    help: false,
    positional: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") result.help = true;
    else if (arg === "--all") result.all = true;
    else if (arg === "--json") result.json = true;
    else if (arg === "--root" || arg === "--baseline" || arg === "--catalog") {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      index += 1;
      if (arg === "--root") result.root = path.resolve(value);
      else if (arg === "--baseline") result.baselinePath = path.resolve(value);
      else result.catalogPath = path.resolve(value);
    } else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else result.positional.push(arg);
  }
  return result;
}

function resolveFromRoot(root, value) {
  return path.isAbsolute(value) ? value : path.resolve(root, value);
}

function parseSubmission(value, fileName) {
  if (!isRecord(value)) throw new Error("submission must be a JSON object");
  for (const key of Object.keys(value)) {
    if (!SUBMISSION_KEYS.has(key)) {
      throw new Error(`submission contains a disallowed field: ${key}`);
    }
  }
  if (value.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`submission.schemaVersion must be ${SCHEMA_VERSION}`);
  }
  const id = readText(value.id, "submission.id", 64, { required: true });
  const version = readText(value.version, "submission.version", 32, { required: true });
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    throw new Error("submission.version must be x.y.z");
  }
  const rawBaseUrl = assertSafeSourceUrl(
    readText(value.rawBaseUrl, "submission.rawBaseUrl", 500, { required: true }),
    "submission.rawBaseUrl",
  );
  const expectedName = `${id}@${version}.json`;
  if (fileName !== expectedName) {
    throw new Error(`submission file must be named ${expectedName}`);
  }
  return { id, version, rawBaseUrl };
}

/** GitHub raw content only: no branches, HTML pages, credentials or mutable URLs. */
export function parseRawBase(rawBaseUrl, version) {
  return parseCreatorRawBase(rawBaseUrl, version, "submission.rawBaseUrl");
}

function assertRepositoryMatches(base, manifest) {
  const url = new URL(manifest.repository);
  const host = url.hostname.toLowerCase();
  if ((host !== "github.com" && host !== "www.github.com") ||
      url.port.length > 0 || url.username.length > 0 || url.password.length > 0 ||
      url.search.length > 0 || url.hash.length > 0 || url.pathname.includes("%")) {
    throw new Error("stremiox.json repository must be a plain HTTPS github.com repository URL");
  }
  const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
  if (segments.length !== 2) {
    throw new Error("stremiox.json repository must contain exactly owner and repository");
  }
  if (segments[0].toLowerCase() !== base.owner.toLowerCase() ||
      segments[1].toLowerCase() !== base.repository.toLowerCase()) {
    throw new Error("stremiox.json repository does not match submission.rawBaseUrl");
  }
}

export function assertUrlUnderBase(url, baseUrl) {
  const candidate = new URL(url);
  const base = new URL(baseUrl);
  if (candidate.origin !== base.origin || candidate.protocol !== "https:") {
    throw new Error(`creator file URL escapes the pinned GitHub base: ${url}`);
  }
  if (!candidate.pathname.startsWith(base.pathname)) {
    throw new Error(`creator file URL escapes the pinned GitHub base: ${url}`);
  }
  if (candidate.search.length > 0 || candidate.hash.length > 0) {
    throw new Error(`creator file URL must not contain a query string or fragment: ${url}`);
  }
  if (candidate.username.length > 0 || candidate.password.length > 0) {
    throw new Error(`creator file URL must not contain credentials: ${url}`);
  }
}

async function readLimitedBody(response, maxBytes, url) {
  const declared = response.headers.get("content-length");
  if (declared !== null && Number.isFinite(Number(declared)) && Number(declared) > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`creator file exceeds the ${maxBytes} byte limit: ${url}`);
  }
  if (response.body === null) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`creator file exceeds the ${maxBytes} byte limit: ${url}`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** HTTPS-only fetcher with revalidated redirects and a pinned GitHub base. */
export async function fetchCreatorFile(url, options = {}) {
  const allowedBaseUrl = options.allowedBaseUrl;
  if (allowedBaseUrl === undefined) throw new Error("fetchCreatorFile requires allowedBaseUrl");
  assertUrlUnderBase(url, allowedBaseUrl);
  let current = url;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_FILE_BYTES;
  for (let hop = 0; hop <= 2; hop += 1) {
    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (location === null) throw new Error("redirect without Location header");
      current = new URL(location, current).toString();
      assertUrlUnderBase(current, allowedBaseUrl);
      await response.body?.cancel().catch(() => undefined);
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${response.status} while fetching ${current}`);
    }
    return await readLimitedBody(response, maxBytes, current);
  }
  throw new Error("too many redirects while fetching a creator file");
}

function compareVersions(left, right) {
  const a = String(left).split(".").map((part) => Number(part) || 0);
  const b = String(right).split(".").map((part) => Number(part) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }
  return 0;
}

function findDefaultCatalog(root) {
  for (const candidate of CATALOG_CANDIDATES) {
    const target = path.join(root, ...candidate.split("/"));
    if (existsSync(target)) return target;
  }
  throw new Error("no published catalog found; pass --baseline <file>");
}

export async function loadCatalogDocument(catalogPath) {
  const parsed = JSON.parse(await readFile(catalogPath, "utf8"));
  if (isRecord(parsed) && parsed.kind === "stremiox-remote-catalog") return parsed.catalog;
  return parsed;
}

function assertCatalogAccepts(catalogValue, entry) {
  const catalog = parseLocalCatalog(catalogValue);
  for (const existing of catalog.entries) {
    if (existing.id !== entry.id) continue;
    if (existing.kind !== entry.kind) {
      throw new Error(`${entry.id} is already published as a ${existing.kind}`);
    }
    if (existing.version === entry.version) {
      throw new Error(`duplicate catalog entry: ${entry.kind}/${entry.id}@${entry.version}`);
    }
    if (compareVersions(existing.version, entry.version) >= 0) {
      throw new Error(`submission.version must be newer than published version ${existing.version}`);
    }
  }
}

export function workflowUrlFromEnv(env) {
  const server = env.GITHUB_SERVER_URL;
  const repository = env.GITHUB_REPOSITORY;
  const runId = env.GITHUB_RUN_ID;
  if (server === undefined || repository === undefined || runId === undefined) return undefined;
  return `${server}/${repository}/actions/runs/${runId}`;
}

export async function validateSubmissionFile(submissionPath, options = {}) {
  const root = options.root ?? process.cwd();
  const target = resolveFromRoot(root, submissionPath);
  const fileName = path.basename(target);
  const bytes = await readFile(target);
  if (bytes.byteLength > MAX_SUBMISSION_BYTES) {
    throw new Error("submission file exceeds the 16 KiB limit");
  }
  const submission = parseSubmission(JSON.parse(new TextDecoder().decode(bytes)), fileName);
  const base = parseRawBase(submission.rawBaseUrl, submission.version);
  const fetcher = options.fetcher ?? fetchCreatorFile;
  const baselinePath = options.baselinePath ?? options.catalogPath;
  const resolvedBaseline = baselinePath === undefined
    ? findDefaultCatalog(root)
    : resolveFromRoot(root, baselinePath);
  const catalogValue = await loadCatalogDocument(resolvedBaseline);

  const staging = await mkdtemp(path.join(os.tmpdir(), "stremiox-submission-"));
  try {
    const descriptorUrl = `${base.baseUrl}stremiox.json`;
    assertUrlUnderBase(descriptorUrl, base.baseUrl);
    const descriptorBytes = await fetcher(descriptorUrl, {
      allowedBaseUrl: base.baseUrl,
      maxBytes: MAX_FILE_BYTES,
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
    if (!(descriptorBytes instanceof Uint8Array)) {
      throw new Error("creator fetcher returned an invalid stremiox.json body");
    }
    if (descriptorBytes.byteLength > MAX_FILE_BYTES) {
      throw new Error("stremiox.json exceeds the 8 MiB limit");
    }
    await writeFile(path.join(staging, "stremiox.json"), descriptorBytes);
    const manifest = parseCreatorManifest(JSON.parse(new TextDecoder().decode(descriptorBytes)));
    if (manifest.id !== submission.id || manifest.version !== submission.version) {
      throw new Error("submission id/version does not match stremiox.json");
    }
    assertRepositoryMatches(base, manifest);

    const validation = {
      status: "validated",
      validatedAt: options.now ?? new Date().toISOString(),
      checks: [
        "submission-schema",
        "immutable-github-ref",
        "manifest-agreement",
        "sha256",
        "permissions",
        "sandbox-source",
        "catalog-schema",
      ],
      ...(options.workflowUrl === undefined ? {} : { workflowUrl: options.workflowUrl }),
    };
    const preliminary = buildCatalogEntryFromCreatorManifest(manifest, {
      rawBaseUrl: base.baseUrl,
      validation,
    });
    const fileUrls = Object.entries(preliminary.files ?? {}).sort(([left], [right]) =>
      left.localeCompare(right));
    if (fileUrls.length === 0 || fileUrls.length > MAX_FILES) {
      throw new Error(`stremiox.json must declare 1 to ${MAX_FILES} hashed files`);
    }

    let totalBytes = 0;
    for (const [relativePath, url] of fileUrls) {
      assertSafeRelativePath(relativePath, `creator file '${relativePath}'`);
      assertUrlUnderBase(url, base.baseUrl);
      const expected = manifest.integrity[relativePath];
      if (expected === undefined) throw new Error(`missing integrity hash for ${relativePath}`);
      const fileBytes = await fetcher(url, {
        allowedBaseUrl: base.baseUrl,
        maxBytes: MAX_FILE_BYTES,
        timeoutMs: DEFAULT_TIMEOUT_MS,
      });
      if (!(fileBytes instanceof Uint8Array)) {
        throw new Error(`creator fetcher returned an invalid body for ${relativePath}`);
      }
      if (fileBytes.byteLength > MAX_FILE_BYTES) {
        throw new Error(`creator file exceeds the ${MAX_FILE_BYTES} byte limit: ${relativePath}`);
      }
      totalBytes += fileBytes.byteLength;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error(`creator package exceeds the ${MAX_TOTAL_BYTES} byte limit`);
      }
      if (sha256Hex(fileBytes) !== expected) {
        throw new Error(`SHA-256 mismatch while fetching: ${relativePath}`);
      }
      const targetPath = path.resolve(staging, ...relativePath.split("/"));
      if (!targetPath.toLowerCase().startsWith(staging.toLowerCase() + path.sep.toLowerCase())) {
        throw new Error(`creator file escapes the package root: ${relativePath}`);
      }
      await mkdir(path.dirname(targetPath), { recursive: true });
      await writeFile(targetPath, fileBytes);
    }

    const result = await validateCreatorProject(staging, {
      rawBaseUrl: base.baseUrl,
      validation,
    });
    const entry = parseMarketplaceEntry(result.entry, 0);
    assertCatalogAccepts(catalogValue, entry);
    return {
      submission: path.relative(root, target).replace(/\\/g, "/"),
      kind: entry.kind,
      id: entry.id,
      version: entry.version,
      rawBaseUrl: base.baseUrl,
      files: result.files,
      size: result.size,
      entry,
    };
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(
      () => undefined,
    );
  }
}

export async function discoverSubmissions(root) {
  const directory = path.join(root, "submissions");
  if (!existsSync(directory)) return [];
  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json") && !entry.name.startsWith("."))
    .map((entry) => path.join("submissions", entry.name))
    .sort();
}

export function assertNoCrossSubmissionConflicts(results) {
  const byId = new Map();
  for (const result of results) {
    const previous = byId.get(result.id);
    if (previous === undefined) {
      byId.set(result.id, result);
      continue;
    }
    if (previous.kind !== result.kind) {
      throw new Error(`${result.id} has submissions for both ${previous.kind} and ${result.kind}`);
    }
    throw new Error(`multiple submissions for ${result.kind}/${result.id}: ${previous.version} and ${result.version}`);
  }
}

export async function validateAllSubmissions(options = {}) {
  const root = options.root ?? process.cwd();
  const submissions = options.submissions ?? await discoverSubmissions(root);
  const validated = [];
  for (const submission of submissions) {
    validated.push(await validateSubmissionFile(submission, options));
  }
  assertNoCrossSubmissionConflicts(validated);
  return validated;
}

export async function runCli(argv, env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (args.all === (args.positional.length > 0)) {
    process.stderr.write(HELP);
    return 2;
  }
  const options = {
    root: args.root,
    baselinePath: args.baselinePath,
    catalogPath: args.catalogPath,
    workflowUrl: workflowUrlFromEnv(env),
  };
  try {
    const results = args.all
      ? await validateAllSubmissions(options)
      : [await validateSubmissionFile(args.positional[0], options)];
    if (args.json) {
      process.stdout.write(`${JSON.stringify({ status: "ok", submissions: results }, null, 2)}\n`);
    } else if (results.length === 0) {
      process.stdout.write("No creator submissions found.\n");
    } else {
      for (const result of results) {
        process.stdout.write(
          `${result.kind}/${result.id}@${result.version}: ${result.files.length} file(s), ` +
            `${result.size} byte(s) verified from ${result.rawBaseUrl}\n`,
        );
      }
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (args.json) {
      process.stdout.write(`${JSON.stringify({ status: "error", message }, null, 2)}\n`);
    } else {
      process.stderr.write(`Creator submission validation failed: ${message}\n`);
    }
    return 1;
  }
}

const invokedPath = process.argv[1] === undefined ? undefined : path.resolve(process.argv[1]);
if (invokedPath === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
