import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

export async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
}

export async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

export async function ensureDirectory(target: string): Promise<void> {
  await mkdir(target, { recursive: true });
}

export async function readTextFile(target: string): Promise<string> {
  return readFile(target, "utf8");
}

export async function readJsonFile<T>(target: string): Promise<T> {
  return JSON.parse(await readTextFile(target)) as T;
}

/** Returns true only for a plain file: no symlink, junction or extra hardlink. */
export async function isSafeRegularFile(target: string): Promise<boolean> {
  try {
    const info = await lstat(target);
    return info.isFile() && !info.isSymbolicLink() && info.nlink <= 1;
  } catch {
    return false;
  }
}

async function assertNoReparseAncestors(start: string): Promise<void> {
  let current = path.resolve(start);
  for (;;) {
    let info;
    try {
      info = await lstat(current);
    } catch {
      return;
    }
    if (info.isSymbolicLink()) {
      throw new Error(`Refusing path through a symlink or junction: ${current}`);
    }
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

async function assertSafeCopyEndpoint(target: string, mustExist: boolean): Promise<void> {
  await assertNoReparseAncestors(path.dirname(target));
  let info;
  try {
    info = await lstat(target);
  } catch {
    if (mustExist) throw new Error(`Copy source does not exist: ${target}`);
    return;
  }
  if (info.isSymbolicLink()) throw new Error(`Refusing to copy through a symlink: ${target}`);
  if (!info.isFile()) throw new Error(`Refusing to copy a non-file: ${target}`);
  if (info.nlink > 1) throw new Error(`Refusing to copy a hardlink: ${target}`);
}

export async function atomicWriteFile(
  target: string,
  contents: string | Uint8Array,
): Promise<void> {
  const directory = path.dirname(target);
  await ensureDirectory(directory);
  // An unguessable name prevents collisions and predictable temp-file planted attacks.
  const temporary = path.join(directory, `.${path.basename(target)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, contents, { flag: "wx" });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

export async function atomicWriteJson(
  target: string,
  value: unknown,
): Promise<void> {
  await atomicWriteFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

export async function copyFileIfExists(source: string, destination: string): Promise<boolean> {
  await assertSafeCopyEndpoint(source, true);
  await assertSafeCopyEndpoint(destination, false);
  if (!(await isFile(source))) return false;
  await ensureDirectory(path.dirname(destination));
  await copyFile(source, destination);
  return true;
}

export async function hashFile(target: string): Promise<string> {
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(target);
    stream.on("data", (chunk: Buffer | string) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve());
  });
  return hash.digest("hex");
}

export async function hashText(contents: string): Promise<string> {
  return createHash("sha256").update(contents, "utf8").digest("hex");
}
