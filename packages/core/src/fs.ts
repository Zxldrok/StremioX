import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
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

export async function atomicWriteFile(
  target: string,
  contents: string | Uint8Array,
): Promise<void> {
  await ensureDirectory(path.dirname(target));
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, target);
}

export async function atomicWriteJson(
  target: string,
  value: unknown,
): Promise<void> {
  await atomicWriteFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

export async function copyFileIfExists(source: string, destination: string): Promise<boolean> {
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
