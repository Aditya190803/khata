import path from "node:path";
import { cache } from "react";
import { recordHistorySafe } from "./history.ts";
import { readJsonFile, readStateJson, writeStateJson } from "./state-store.ts";
import type { Books, SyncPayload } from "./types.ts";

// One JSON snapshot is enough for one business. It lives in a file under DATA_DIR, or in a
// private Vercel Blob store when one is connected, because Vercel's disk is read-only.

const BOOKS_KEY = "books.json";
const samplePath = () => path.resolve(process.cwd(), "data", "sample.json");

/** Read only the synced live snapshot, or null if nothing has been synced yet. */
export async function readLiveBooks(): Promise<SyncPayload | null> {
  const live = await readStateJson<SyncPayload>(BOOKS_KEY);
  // Files from before format 2 lack ledger lines; the next sync replaces them.
  return live?.format === 2 ? live : null;
}

/** Cached per request, since the layout and the page both need the books. */
export const loadBooks = cache(async (): Promise<Books> => {
  const live = await readLiveBooks();
  if (live) return { ...live, isSample: false };
  const sample = await readJsonFile<SyncPayload>(samplePath());
  if (!sample) throw new Error("No synced data and no data/sample.json. Run `npm run sample`.");
  return { ...sample, isSample: true };
});

/** Each push is a complete snapshot, so it simply replaces the last one, and records a daily copy. */
export async function saveSync(payload: SyncPayload): Promise<void> {
  await writeStateJson(BOOKS_KEY, payload);
  // A failed history write must never fail the sync.
  await recordHistorySafe(payload);
}
