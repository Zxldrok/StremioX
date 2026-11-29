import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function parseArgs(argv) {
  let archive = null;
  let tag = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--tag") {
      tag = argv[index + 1];
      index += 1;
      if (!tag) throw new Error("--tag requires a value");
    } else if (!arg.startsWith("-") && archive === null) {
      archive = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { archive, tag };
}

function findEndOfCentralDirectory(buffer) {
  const minimum = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error("Not a ZIP archive: end-of-central-directory record was not found");
}

function readZip(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  const entries = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > eocd) {
    throw new Error("Invalid ZIP archive: central directory overlaps the footer");
  }

  const byName = new Map();
  let cursor = centralOffset;
  for (let index = 0; index < entries; index += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("Invalid ZIP archive: bad central directory signature");
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    cursor += 46 + nameLength + extraLength + commentLength;

    if ((flags & 1) !== 0) throw new Error(`Encrypted ZIP entry: ${name}`);
    if (method !== 0) throw new Error(`Unsupported ZIP compression method for ${name}: ${method}`);
    if (compressedSize !== uncompressedSize) {
      throw new Error(`ZIP entry size mismatch: ${name}`);
    }
    if (name.startsWith("/") || name.includes("\\") || name.split("/").includes("..")) {
      throw new Error(`Unsafe ZIP entry name: ${name}`);
    }
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local header for ZIP entry: ${name}`);
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const localName = buffer
      .subarray(localOffset + 30, localOffset + 30 + localNameLength)
      .toString("utf8");
    if (localName !== name) throw new Error(`ZIP entry name mismatch: ${name} / ${localName}`);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(start, start + uncompressedSize);
    if (data.length !== uncompressedSize) throw new Error(`Truncated ZIP entry: ${name}`);
    if (crc32(data) !== expectedCrc) throw new Error(`ZIP CRC mismatch: ${name}`);
    byName.set(name, data);
  }
  return byName;
}

async function main() {
  const { archive, tag } = parseArgs(process.argv.slice(2));
  const rootPackage = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const version = rootPackage.version;
  const archiveName = `stremiox-${version}-windows-x64.zip`;
  const archivePath = path.resolve(ROOT, archive ?? path.join("release", archiveName));
  if (path.basename(archivePath) !== archiveName) {
    throw new Error(`Archive must be named ${archiveName}, got ${path.basename(archivePath)}`);
  }
  if (tag !== null && tag.replace(/^v/, "") !== version) {
    throw new Error(`Tag ${tag} does not match package version ${version}`);
  }

  const bytes = await readFile(archivePath);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const sidecarPath = `${archivePath}.sha256`;
  const sidecar = (await readFile(sidecarPath, "utf8")).trim().split(/\r?\n/)[0] ?? "";
  const parts = sidecar.split(/\s+/);
  if (parts.length < 2 || !/^[a-f0-9]{64}$/.test(parts[0] ?? "")) {
    throw new Error(`Malformed checksum sidecar: ${sidecarPath}`);
  }
  if (path.basename(parts.slice(1).join(" ")) !== archiveName) {
    throw new Error(`Checksum sidecar names '${parts[1]}' instead of ${archiveName}`);
  }
  if (parts[0] !== digest) throw new Error("Release checksum does not match the archive");

  const files = readZip(bytes);
  const required = [
    "stremiox.mjs",
    "VERSION",
    "LICENSE",
    "install.ps1",
    "uninstall.ps1",
    "node_modules/@stremiox/cli/dist/index.js",
  ];
  for (const name of required) {
    if (!files.has(name)) throw new Error(`Release archive is missing ${name}`);
  }
  if ((files.get("VERSION") ?? Buffer.alloc(0)).toString("utf8").trim() !== version) {
    throw new Error("Release VERSION entry does not match package.json");
  }
  if (!(files.get("stremiox.mjs") ?? Buffer.alloc(0)).toString("utf8").includes("@stremiox/cli/dist/index.js")) {
    throw new Error("Release entrypoint does not load the packaged CLI");
  }

  const packageEntries = [...files.keys()].filter((name) =>
    /^node_modules\/@stremiox\/[^/]+\/package\.json$/.test(name),
  );
  if (packageEntries.length < 9) {
    throw new Error(`Expected at least 9 packaged workspace packages, found ${packageEntries.length}`);
  }
  for (const name of packageEntries) {
    const manifest = JSON.parse((files.get(name) ?? Buffer.alloc(0)).toString("utf8"));
    if (manifest.version !== version) {
      throw new Error(`${name} declares version ${manifest.version}, expected ${version}`);
    }
  }

  process.stdout.write(
    `Release validated: ${archiveName}\nSHA-256: ${digest}\nEntries: ${files.size}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`Release validation failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
