import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getDefaultSources,
  verifyRemoteCatalog,
} from "../packages/marketplace/dist/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function main(argv) {
  const [catalogArg, publicKeyArg, keyIdArg, ...extra] = argv;
  if (extra.length > 0 || catalogArg === "--help" || catalogArg === "-h") {
    process.stdout.write(
      "Usage: node tools/verify-catalog-signature.mjs [catalog.json] [public-key.pem] [key-id]\n",
    );
    return catalogArg === undefined || catalogArg === "--help" || catalogArg === "-h" ? 0 : 2;
  }
  const catalogPath = path.resolve(
    catalogArg ?? path.join(root, "marketplace", "community", "catalog.json"),
  );
  const defaults = getDefaultSources();
  const defaultSource = defaults[0];
  if (defaultSource === undefined && publicKeyArg === undefined) {
    throw new Error("No built-in marketplace source is configured; pass a public key file");
  }
  const defaultKeyId = defaultSource === undefined
    ? undefined
    : Object.keys(defaultSource.publicKeys)[0];
  const keyId = keyIdArg ?? defaultKeyId;
  const publicKey = publicKeyArg === undefined
    ? defaultSource?.publicKeys[keyId ?? ""]
    : await readFile(path.resolve(publicKeyArg), "utf8");
  if (keyId === undefined || publicKey === undefined) {
    throw new Error("No pinned public key is available for verification");
  }
  const source = {
    name: publicKeyArg === undefined ? defaultSource.name : "marketplace-publication",
    url: publicKeyArg === undefined ? defaultSource.url : catalogArg,
    enabled: true,
    addedAt: "2026-11-29T00:00:00.000Z",
    trust: "verified",
    publicKeys: { [keyId]: publicKey },
    minSignatures: 1,
    priority: 10,
  };
  const document = JSON.parse(await readFile(catalogPath, "utf8"));
  const verification = verifyRemoteCatalog(document, source, {
    fetchedAt: "2026-11-29T00:00:00.000Z",
  });
  const invalid = verification.signatures.filter((signature) => !signature.valid);
  if (invalid.length > 0) {
    throw new Error(
      `catalog signature verification failed: ${invalid.map((signature) => `${signature.keyId}: ${signature.reason}`).join("; ")}`,
    );
  }
  process.stdout.write(`${JSON.stringify({
    catalog: path.relative(root, catalogPath).replace(/\\/g, "/"),
    source: source.name,
    signatures: verification.signatures,
    envelopeDigest: verification.envelopeDigest,
    entries: verification.catalog.entries.map((entry) => `${entry.kind}/${entry.id}@${entry.version}`),
  }, null, 2)}\n`);
  return 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stdout.write(`${JSON.stringify({ status: "error", message }, null, 2)}\n`);
  process.exitCode = 1;
}
