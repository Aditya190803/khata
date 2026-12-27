import { deleteStateKey, listStateKeys, readStateJson, writeStateJson } from "./state-store.ts";
import type { SyncPayload } from "./types.ts";

// Daily history of synced books: one snapshot per day, keeping the last 30 days.
// Works identically on DATA_DIR files and private Vercel Blob.

export const HISTORY_PREFIX = "history/";
export const UNDO_KEY = "history/undo.json";
/** What each copy holds, so the page need not open up to 30 full sets of books. */
export const INDEX_KEY = "history/index.json";
export const MAX_HISTORY_DAYS = 30;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEY_DAY_RE = /^history\/(\d{4}-\d{2}-\d{2})\.json$/;

export type HistoryStore = {
  read: <T>(key: string) => Promise<T | null>;
  write: (key: string, value: unknown) => Promise<void>;
  del: (key: string) => Promise<void>;
  list: (prefix: string) => Promise<string[]>;
};

const defaultStore: HistoryStore = {
  read: readStateJson,
  write: writeStateJson,
  del: deleteStateKey,
  list: listStateKeys,
};

export type HistoryEntry = {
  day: string;
  company: string;
  syncedAt: string;
  ledgers: number;
  vouchers: number;
  bills: number | null;
};

export type UndoInfo = {
  savedAt: string;
  restoredDay: string;
  company: string;
  syncedAt: string;
};

type UndoRecord = {
  savedAt: string;
  restoredDay: string;
  books: SyncPayload;
};

export function isValidDay(day: string): boolean {
  if (!DAY_RE.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

export function historyKeyForDay(day: string): string {
  if (!isValidDay(day)) throw new Error(`Invalid history day: ${day}`);
  return `${HISTORY_PREFIX}${day}.json`;
}

export function dayFromSyncedAt(syncedAt: string): string {
  const candidate = syncedAt.slice(0, 10);
  if (isValidDay(candidate)) return candidate;
  return new Date().toISOString().slice(0, 10);
}

type HistoryIndex = Record<string, HistoryEntry>;

async function readIndex(store: HistoryStore): Promise<HistoryIndex> {
  try {
    return (await store.read<HistoryIndex>(INDEX_KEY)) ?? {};
  } catch {
    return {};
  }
}

const describe = (day: string, books: SyncPayload): HistoryEntry => ({
  day,
  company: books.company,
  syncedAt: books.synced_at,
  ledgers: books.ledgers.length,
  vouchers: books.vouchers.length,
  bills: books.bills ? books.bills.length : null,
});

/**
 * Save one copy per day and prune copies beyond the 30 most recent days.
 * Errors propagate to caller; use recordHistorySafe() when saving during a sync.
 */
export async function saveDailyHistory(
  payload: SyncPayload,
  store: HistoryStore = defaultStore,
  maxDays = MAX_HISTORY_DAYS,
): Promise<string> {
  const day = dayFromSyncedAt(payload.synced_at);
  const key = historyKeyForDay(day);
  await store.write(key, payload);

  const keys = await store.list(HISTORY_PREFIX);
  const index = await readIndex(store);
  index[day] = describe(day, payload);
  const dated = keys
    .map((k) => {
      const m = KEY_DAY_RE.exec(k);
      return m ? { key: k, day: m[1] } : null;
    })
    .filter((x): x is { key: string; day: string } => x !== null)
    .sort((a, b) => b.day.localeCompare(a.day));

  for (const old of dated.slice(maxDays)) {
    await store.del(old.key);
    delete index[old.day];
  }
  await store.write(INDEX_KEY, index);
  return day;
}

/** Save daily history without ever failing the sync that triggered it. */
export async function recordHistorySafe(
  payload: SyncPayload,
  store: HistoryStore = defaultStore,
  maxDays = MAX_HISTORY_DAYS,
): Promise<boolean> {
  try {
    await saveDailyHistory(payload, store, maxDays);
    return true;
  } catch {
    return false;
  }
}

export async function listHistory(
  store: HistoryStore = defaultStore,
): Promise<{ entries: HistoryEntry[]; undo: UndoInfo | null }> {
  const keys = await store.list(HISTORY_PREFIX);
  const days = keys
    .map((k) => KEY_DAY_RE.exec(k)?.[1] ?? null)
    .filter((d): d is string => d !== null)
    .sort((a, b) => b.localeCompare(a));

  const index = await readIndex(store);
  const entries: HistoryEntry[] = [];
  for (const day of days) {
    if (index[day]) {
      entries.push(index[day]);
      continue;
    }
    try {
      const snap = await store.read<SyncPayload>(historyKeyForDay(day));
      if (snap?.format !== 2) continue;
      entries.push(describe(day, snap));
    } catch {
      // Skip unreadable entries rather than breaking the page.
    }
  }

  let undo: UndoInfo | null = null;
  try {
    const rec = await store.read<UndoRecord>(UNDO_KEY);
    if (rec?.books?.format === 2) {
      undo = {
        savedAt: rec.savedAt,
        restoredDay: rec.restoredDay,
        company: rec.books.company,
        syncedAt: rec.books.synced_at,
      };
    }
  } catch {
    undo = null;
  }

  return { entries, undo };
}

export type RestoreResult = { ok: true; day: string } | { ok: false; error: string };

/**
 * Restore a saved daily snapshot as the live books, keeping the previous live
 * copy in history/undo.json so the restore can be undone.
 */
export async function restoreHistoryDay(
  day: string,
  store: HistoryStore = defaultStore,
  now = new Date(),
): Promise<RestoreResult> {
  if (!isValidDay(day)) return { ok: false, error: "Invalid date." };
  const snapshot = await store.read<SyncPayload>(historyKeyForDay(day));
  if (!snapshot || snapshot.format !== 2) {
    return { ok: false, error: `No saved copy found for ${day}.` };
  }
  const current = await store.read<SyncPayload>("books.json");
  if (current?.format === 2) {
    const undoRecord: UndoRecord = {
      savedAt: now.toISOString(),
      restoredDay: day,
      books: current,
    };
    await store.write(UNDO_KEY, undoRecord);
  }
  await store.write("books.json", snapshot);
  return { ok: true, day };
}

export type UndoResult = { ok: true; syncedAt: string } | { ok: false; error: string };

/** Put back the books that were live right before the last restore. */
export async function undoRestore(store: HistoryStore = defaultStore): Promise<UndoResult> {
  const rec = await store.read<UndoRecord>(UNDO_KEY);
  if (!rec?.books || rec.books.format !== 2) {
    return { ok: false, error: "There is no restore to undo." };
  }
  await store.write("books.json", rec.books);
  await store.del(UNDO_KEY);
  return { ok: true, syncedAt: rec.books.synced_at };
}
