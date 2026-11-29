import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RELEASE_DIR = path.join(ROOT, "release");

/**
 * Text is normalized to LF so a CRLF Windows checkout and an LF CI checkout
 * produce byte-identical archives. Signed marketplace artifacts are excluded:
 * their bytes are hashed by the catalog signature and must never be rewritten.
 */
const TEXT_EXTENSIONS = new Set([
  ".js", ".mjs", ".cjs", ".ts", ".json", ".md", ".txt",
  ".ps1", ".css", ".html", ".yml", ".yaml", ".map",
]);
const TEXT_FILE_NAMES = new Set(["LICENSE", "VERSION"]);
const SIGNED_PREFIXES = ["marketplace/community/"];

function normalizeEntryData(name, data) {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const normalizedName = name.replace(/\\/g, "/");
  if (SIGNED_PREFIXES.some((prefix) => normalizedName.startsWith(prefix))) return bytes;
  const extension = path.posix.extname(normalizedName).toLowerCase();
  if (!TEXT_EXTENSIONS.has(extension) && !TEXT_FILE_NAMES.has(path.posix.basename(normalizedName))) {
    return bytes;
  }
  return Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"));
}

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

/**
 * Minimal deterministic ZIP writer (stored entries). The release payload is
 * small and this avoids adding a runtime dependency just to build an archive.
 */
function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const name = Buffer.from(file.name.replace(/\\/g, "/"), "utf8");
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, end]);
}

async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(entryPath);
    else yield entryPath;
  }
}

function addFile(files, name, data) {
  files.push({ name, data: normalizeEntryData(name, data) });
}

async function main() {
  const rootPackage = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const coreVersion = await import(new URL("../packages/core/dist/version.js", import.meta.url).href);
  if (coreVersion.STREMIOX_VERSION !== rootPackage.version) {
    throw new Error(
      `Version mismatch: package.json=${rootPackage.version}, core=${coreVersion.STREMIOX_VERSION}`,
    );
  }
  const version = rootPackage.version;
  const archiveName = `stremiox-${version}-windows-x64.zip`;
  const files = [];

  const packagesDirectory = path.join(ROOT, "packages");
  const packages = (await readdir(packagesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const name of packages) {
    const distDirectory = path.join(packagesDirectory, name, "dist");
    let indexFiles;
    try {
      indexFiles = await readdir(distDirectory);
    } catch {
      continue;
    }
    if (!indexFiles.includes("index.js")) continue;

    const prefix = `node_modules/@stremiox/${name}`;
    for await (const file of walk(distDirectory)) {
      const relative = path.relative(distDirectory, file).replace(/\\/g, "/");
      addFile(files, `${prefix}/dist/${relative}`, await readFile(file));
    }
    addFile(files, `${prefix}/package.json`, `${JSON.stringify(
      {
        name: `@stremiox/${name}`,
        version,
        type: "module",
        main: "dist/index.js",
        types: "dist/index.d.ts",
        exports: {
          ".": {
            types: "./dist/index.d.ts",
            import: "./dist/index.js",
          },
        },
      },
      null,
      2,
    )}\n`);
  }

  addFile(files, "stremiox.mjs", 'import "./node_modules/@stremiox/cli/dist/index.js";\n');
  addFile(files, "VERSION", `${version}\n`);
  addFile(files, "LICENSE", await readFile(path.join(ROOT, "LICENSE")));
  addFile(files, "uninstall.ps1", await readFile(path.join(ROOT, "tools", "uninstall.ps1")));
  addFile(files, "install.ps1", await readFile(path.join(ROOT, "install.ps1")));

  files.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  const manifest = {
    version,
    generatedBy: "tools/build-release.mjs",
    fileCount: files.length,
    files: files.map((file) => {
      const bytes = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
      return {
        name: file.name,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    }),
  };
  addFile(files, "MANIFEST.json", `${JSON.stringify(manifest, null, 2)}\n`);

  await mkdir(RELEASE_DIR, { recursive: true });
  const archivePath = path.join(RELEASE_DIR, archiveName);
  await rm(archivePath, { force: true });
  const archive = buildZip(files);
  await writeFile(archivePath, archive);
  const checksum = createHash("sha256").update(archive).digest("hex");
  await writeFile(
    path.join(RELEASE_DIR, `${archiveName}.sha256`),
    `${checksum}  ${archiveName}\n`,
  );
  const aliasName = "stremiox-windows-x64.zip";
  await copyFile(archivePath, path.join(RELEASE_DIR, aliasName));
  await writeFile(
    path.join(RELEASE_DIR, `${aliasName}.sha256`),
    `${checksum}  ${aliasName}\n`,
  );

  process.stdout.write(
    `${JSON.stringify({
      archive: archivePath,
      sha256: checksum,
      files: files.length,
      normalizedText: true,
      manifest: "MANIFEST.json",
    }, null, 2)}\n`,
  );
}

await main();
