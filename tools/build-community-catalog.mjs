import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseLocalCatalog } from "../packages/marketplace/dist/index.js";
import {
  loadCatalogDocument,
  validateAllSubmissions,
  workflowUrlFromEnv,
} from "./validate-creator-submission.mjs";

const HELP = `Usage: node tools/build-community-catalog.mjs [options]

Options:
  --root <directory>       Marketplace repository root (default: cwd)
  --baseline <file>        Published signed catalog (default: catalog/catalog.json)
  --curation <file>        Maintainer curation (default: catalog/curation.json)
  --output <file>          Unsigned catalog to write (default: catalog/catalog.unsigned.json)
  --updated-at <iso-date>  Catalog updatedAt (default: CATALOG_UPDATED_AT or latest publishedAt)
  --json                   Emit a single JSON result
  --help                   Show this help

Every submission is validated before the catalog is regenerated. Maintainer
curation may only set featured=true; all other trusted fields come from the
validator or the published baseline.
`;

const CURATION_KEYS = new Set(["schemaVersion", "featured"]);
const FEATURED_PATTERN = /^(theme|extension)\/[a-z0-9][a-z0-9._-]*@\d+\.\d+\.\d+$/;

function parseArgs(argv) {
  const result = {
    root: process.cwd(),
    baselinePath: undefined,
    curationPath: undefined,
    outputPath: undefined,
    updatedAt: undefined,
    json: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") result.help = true;
    else if (arg === "--json") result.json = true;
    else if (["--root", "--baseline", "--curation", "--output", "--updated-at"].includes(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      index += 1;
      if (arg === "--root") result.root = path.resolve(value);
      else if (arg === "--baseline") result.baselinePath = path.resolve(value);
      else if (arg === "--curation") result.curationPath = path.resolve(value);
      else if (arg === "--output") result.outputPath = path.resolve(value);
      else result.updatedAt = value;
    } else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  return result;
}

function resolveFromRoot(root, value, fallback) {
  if (value === undefined) return path.join(root, ...fallback.split("/"));
  return path.isAbsolute(value) ? value : path.resolve(root, value);
}

export function entryKey(entry) {
  return `${entry.kind}/${entry.id}@${entry.version}`;
}

function slotKey(entry) {
  return `${entry.kind}/${entry.id}`;
}

function assertCuration(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("curation must be a JSON object");
  }
  for (const key of Object.keys(value)) {
    if (!CURATION_KEYS.has(key)) throw new Error(`curation contains a disallowed field: ${key}`);
  }
  if (value.schemaVersion !== 1) throw new Error("curation.schemaVersion must be 1");
  if (!Array.isArray(value.featured)) throw new Error("curation.featured must be an array");
  const result = [];
  for (const [index, item] of value.featured.entries()) {
    if (typeof item !== "string" || !FEATURED_PATTERN.test(item)) {
      throw new Error(`curation.featured[${index}] is not a valid entry key`);
    }
    if (result.includes(item)) throw new Error(`curation.featured contains a duplicate: ${item}`);
    result.push(item);
  }
  return result;
}

function compareEntries(left, right) {
  return [left.kind, left.id, left.version].join("/").localeCompare(
    [right.kind, right.id, right.version].join("/"),
  );
}

function resolveUpdatedAt(provided, baseline, entries) {
  const candidates = [provided, baseline.updatedAt, ...entries.map((entry) => entry.publishedAt)]
    .filter((value) => typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value)));
  if (provided !== undefined && !candidates.includes(provided)) {
    throw new Error("updatedAt must be an ISO date");
  }
  return candidates.sort().at(-1) ?? "2026-11-29T00:00:00.000Z";
}

export async function buildCommunityCatalog(options = {}) {
  const root = options.root ?? process.cwd();
  const baselinePath = resolveFromRoot(root, options.baselinePath, "catalog/catalog.json");
  const curationPath = resolveFromRoot(root, options.curationPath, "catalog/curation.json");
  const outputPath = resolveFromRoot(root, options.outputPath, "catalog/catalog.unsigned.json");
  const submissions = await validateAllSubmissions({
    root,
    baselinePath,
    fetcher: options.fetcher,
    now: options.now,
    workflowUrl: options.workflowUrl,
  });

  const baselineDocument = await loadCatalogDocument(baselinePath);
  const baseline = parseLocalCatalog(baselineDocument);
  const curation = assertCuration(JSON.parse(await readFile(curationPath, "utf8")));

  const bySlot = new Map();
  for (const entry of baseline.entries) bySlot.set(slotKey(entry), { ...entry });
  for (const result of submissions) bySlot.set(slotKey(result.entry), { ...result.entry });

  const entries = [...bySlot.values()].map((entry) => {
    const curated = curation.includes(entryKey(entry));
    const { featured, ...rest } = entry;
    return curated ? { ...rest, featured: true } : rest;
  }).sort(compareEntries);

  const known = new Set(entries.map(entryKey));
  for (const key of curation) {
    if (!known.has(key)) throw new Error(`curation.featured references an unknown entry: ${key}`);
  }
  const updatedAt = resolveUpdatedAt(
    options.updatedAt ?? process.env.CATALOG_UPDATED_AT,
    baseline,
    entries,
  );
  const document = {
    version: 1,
    name: "StremioX Community Marketplace",
    updatedAt,
    entries,
  };
  parseLocalCatalog(document);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  return {
    output: path.relative(root, outputPath).replace(/\\/g, "/"),
    updatedAt,
    submissions: submissions.map((result) => ({
      submission: result.submission,
      entry: entryKey(result.entry),
    })),
    entries: entries.map(entryKey),
    featured: curation.filter((key) => known.has(key)),
  };
}

export async function runCli(argv, env = process.env) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n${HELP}`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(HELP);
    return 0;
  }
  try {
    const result = await buildCommunityCatalog({
      root: args.root,
      baselinePath: args.baselinePath,
      curationPath: args.curationPath,
      outputPath: args.outputPath,
      updatedAt: args.updatedAt ?? env.CATALOG_UPDATED_AT,
      workflowUrl: workflowUrlFromEnv(env),
    });
    if (args.json) {
      process.stdout.write(`${JSON.stringify({ status: "ok", ...result }, null, 2)}\n`);
    } else {
      process.stdout.write(
        `Wrote ${result.entries.length} catalog entr${result.entries.length === 1 ? "y" : "ies"} ` +
          `from ${result.submissions.length} submission(s) to ${result.output}\n`,
      );
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (args.json) {
      process.stdout.write(`${JSON.stringify({ status: "error", message }, null, 2)}\n`);
    } else {
      process.stderr.write(`Community catalog build failed: ${message}\n`);
    }
    return 1;
  }
}

const invokedPath = process.argv[1] === undefined ? undefined : path.resolve(process.argv[1]);
if (invokedPath === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
