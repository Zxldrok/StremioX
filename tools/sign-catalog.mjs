import { createPrivateKey, sign } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { canonicalBytes } from "../packages/marketplace/dist/canonical.js";

const [catalogPath, keyPath, keyId, outputPath] = process.argv.slice(2);
if (!catalogPath || !keyPath || !keyId || !outputPath) {
  process.stderr.write(
    "Usage: node tools/sign-catalog.mjs <catalog.json> <private-key.pem> <key-id> <signed-output.json>\n",
  );
  process.exit(2);
}

const catalog = JSON.parse(await readFile(path.resolve(catalogPath), "utf8"));
const privateKey = createPrivateKey(await readFile(path.resolve(keyPath), "utf8"));
const payload = {
  kind: "stremiox-remote-catalog",
  schemaVersion: 1,
  catalog,
};
const value = sign(null, canonicalBytes(payload), privateKey).toString("hex");
const envelope = {
  kind: payload.kind,
  schemaVersion: payload.schemaVersion,
  catalog,
  signatures: [{ keyId, algorithm: "ed25519", value }],
};
await writeFile(path.resolve(outputPath), `${JSON.stringify(envelope, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({
  signed: path.resolve(outputPath),
  keyId,
  signature: value,
}, null, 2)}\n`);
