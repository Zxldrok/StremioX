import { generateKeyPairSync } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";

const [privatePath, publicPath] = process.argv.slice(2);
if (!privatePath || !publicPath) {
  process.stderr.write(
    "Usage: node tools/generate-catalog-key.mjs <private-key.pem> <public-key.pem>\n",
  );
  process.exit(2);
}

const pair = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
await writeFile(path.resolve(privatePath), pair.privateKey, { mode: 0o600 });
await writeFile(path.resolve(publicPath), pair.publicKey);
process.stdout.write(`${JSON.stringify({
  privateKey: path.resolve(privatePath),
  publicKey: path.resolve(publicPath),
}, null, 2)}\n`);
