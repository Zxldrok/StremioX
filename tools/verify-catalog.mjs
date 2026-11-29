import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensurePackageFiles,
  getDefaultSources,
  validatePackage,
  verifyRemoteCatalog,
} from "../packages/marketplace/dist/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = process.argv[2] ?? path.join(root, "marketplace", "community", "catalog.json");
const source = getDefaultSources()[0];
if (source === undefined) throw new Error("No built-in marketplace source is configured");

const RAW_PREFIX = "https://raw.githubusercontent.com/Zxldrok/StremioX/main/";
const document = JSON.parse(await readFile(catalogPath, "utf8"));
const verification = verifyRemoteCatalog(document, source, {
  fetchedAt: "2026-11-29T00:00:00.000Z",
});

const fetcher = async (url) => {
  if (!url.startsWith(RAW_PREFIX)) throw new Error(`Unexpected remote file URL: ${url}`);
  const relativePath = url.slice(RAW_PREFIX.length);
  const localPath = path.resolve(root, ...relativePath.split("/"));
  if (!localPath.toLowerCase().startsWith(root.toLowerCase() + path.sep.toLowerCase())) {
    throw new Error(`Remote file URL escapes the repository: ${url}`);
  }
  return { status: 200, body: new Uint8Array(await readFile(localPath)), contentType: null };
};

const isolated = await mkdtemp(path.join(tmpdir(), "stremiox-catalog-verify-"));
const env = {
  ...process.env,
  APPDATA: path.join(isolated, "appdata"),
  LOCALAPPDATA: path.join(isolated, "localappdata"),
};
try {
  for (const entry of verification.catalog.entries) {
    await ensurePackageFiles(entry, env, { fetcher, maxBytes: 64 * 1024 * 1024 });
    await validatePackage(entry, {
      version: 1,
      shellVersion: "4.4.181",
      uiBuild: null,
      updatedAt: "2026-11-29T00:00:00.000Z",
    }, env);
  }
  process.stdout.write(`${JSON.stringify({
    catalog: path.relative(root, catalogPath).replace(/\\/g, "/"),
    source: source.name,
    signatures: verification.signatures,
    envelopeDigest: verification.envelopeDigest,
    entries: verification.catalog.entries.map((entry) => `${entry.kind}/${entry.id}@${entry.version}`),
    remoteBytesVerified: verification.catalog.entries.filter((entry) => entry.files !== undefined).length,
  }, null, 2)}\n`);
} finally {
  await rm(isolated, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
}
