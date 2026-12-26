import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import type { Books, SyncPayload } from "./types.ts";

// A plain JSON file is enough for one agency. Swap this module for Postgres,
// SQLite or KV when you host it somewhere with a read-only disk.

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

export async function loadBooks(): Promise<Books> {
  const live = await readJson<SyncPayload>(livePath());
  // Files from before format 2 lack ledger lines; the next sync replaces them.
  if (live?.format === 2) return { ...live, isSample: false };
  const sample = await readJson<SyncPayload>(samplePath());
  if (!sample) throw new Error("No synced data and no data/sample.json. Run `npm run sample`.");
  return { ...sample, isSample: true };
}

/** Each push is a complete snapshot, so it simply replaces the last one. */
export async function saveSync(payload: SyncPayload): Promise<void> {
  await mkdir(dir(), { recursive: true });
  const tmp = `${livePath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(payload));
  await rename(tmp, livePath());
}
