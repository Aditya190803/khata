import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { config } from "./config.ts";
import type { Books, SyncPayload } from "./types.ts";

// One JSON snapshot is enough for one agency. It lives in a file under DATA_DIR, or in a
// private Vercel Blob store when one is connected, because Vercel's disk is read-only.

const BLOB = "books.json";
const useBlob = () => Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

const dir = () => path.resolve(/*turbopackIgnore: true*/ process.cwd(), config.dataDir);
const livePath = () => path.join(dir(), "books.json");
const samplePath = () => path.resolve(process.cwd(), "data", "sample.json");

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

async function readBlob(): Promise<SyncPayload | null> {
  const { get } = await import("@vercel/blob");
  // Skip the CDN copy, which can be older than the last sync.
  const found = await get(BLOB, { access: "private", useCache: false });
  return found?.stream ? ((await new Response(found.stream).json()) as SyncPayload) : null;
}

/** Read only the synced live snapshot, or null if nothing has been synced yet. */
export async function readLiveBooks(): Promise<SyncPayload | null> {
  const live = useBlob() ? await readBlob() : await readJson<SyncPayload>(livePath());
  // Files from before format 2 lack ledger lines; the next sync replaces them.
  return live?.format === 2 ? live : null;
}

/** Cached per request, since the layout and the page both need the books. */
export const loadBooks = cache(async (): Promise<Books> => {
  const live = await readLiveBooks();
  if (live) return { ...live, isSample: false };
  const sample = await readJson<SyncPayload>(samplePath());
  if (!sample) throw new Error("No synced data and no data/sample.json. Run `npm run sample`.");
  return { ...sample, isSample: true };
});

/** Each push is a complete snapshot, so it simply replaces the last one. */
export async function saveSync(payload: SyncPayload): Promise<void> {
  if (useBlob()) {
    const { put } = await import("@vercel/blob");
    await put(BLOB, JSON.stringify(payload), { access: "private", allowOverwrite: true, contentType: "application/json" });
    return;
  }
  if (process.env.VERCEL) throw new Error("Connect a private Vercel Blob store to this project to keep synced books.");
  await mkdir(dir(), { recursive: true });
  const tmp = `${livePath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(payload));
  await rename(tmp, livePath());
}
