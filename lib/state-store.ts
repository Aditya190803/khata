import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";

// Shared JSON key-value store backed by DATA_DIR (Docker / local) or a private
// Vercel Blob store (Vercel). Has no React dependency so Node tests can import it directly.

export const useBlobStore = () => Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

export function dataDirPath(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.DATA_DIR ?? config.dataDir);
}

function filePathForKey(key: string): string {
  const base = dataDirPath();
  const clean = key.replace(/^\/+/, "");
  const full = path.resolve(base, ...clean.split("/"));
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return full;
}

export async function readJsonFile<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function readStateJson<T>(key: string): Promise<T | null> {
  if (useBlobStore()) {
    const { get } = await import("@vercel/blob");
    // Skip the CDN copy, which can be older than the last write.
    const found = await get(key, { access: "private", useCache: false });
    return found?.stream ? ((await new Response(found.stream).json()) as T) : null;
  }
  return readJsonFile<T>(filePathForKey(key));
}

export async function writeStateJson(key: string, value: unknown): Promise<void> {
  if (useBlobStore()) {
    const { put } = await import("@vercel/blob");
    await put(key, JSON.stringify(value), {
      access: "private",
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }
  if (process.env.VERCEL) {
    throw new Error("Connect a private Vercel Blob store to this project to keep synced books.");
  }
  const target = filePathForKey(key);
  await mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tmp, JSON.stringify(value));
  await rename(tmp, target);
}

export async function deleteStateKey(key: string): Promise<void> {
  if (useBlobStore()) {
    const { del } = await import("@vercel/blob");
    await del(key);
    return;
  }
  try {
    await unlink(filePathForKey(key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

export async function listStateKeys(prefix: string): Promise<string[]> {
  if (useBlobStore()) {
    const { list } = await import("@vercel/blob");
    const out: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor });
      for (const item of page.blobs) out.push(item.pathname);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return out;
  }
  const cleanPrefix = prefix.replace(/^\/+/, "");
  const folder = filePathForKey(cleanPrefix.replace(/\/$/, ""));
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    const basePrefix = cleanPrefix.endsWith("/") ? cleanPrefix : `${cleanPrefix}/`;
    return entries.filter((e) => e.isFile() && !e.name.endsWith(".tmp")).map((e) => `${basePrefix}${e.name}`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}
