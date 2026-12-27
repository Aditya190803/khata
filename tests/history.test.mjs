// Daily books history, 30-day retention, restore + undo, and failure safety. Run: npm test
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  listHistory,
  MAX_HISTORY_DAYS,
  recordHistorySafe,
  restoreHistoryDay,
  saveDailyHistory,
  undoRestore,
} from "../lib/history.ts";
import { readStateJson, writeStateJson } from "../lib/state-store.ts";

function makeSnapshot(day, company = "Demo Co", ledgerCount = 2) {
  return {
    format: 2,
    company,
    synced_at: `${day}T12:00:00+05:30`,
    period: { from: "2026-04-01", to: day },
    ledgers: Array.from({ length: ledgerCount }, (_, i) => ({
      name: `L${i}`,
      groups: ["Sundry Debtors"],
      opening_balance: 0,
      closing_balance: -100,
    })),
    vouchers: [],
    bills: null,
  };
}

test("daily history keeps one copy per day, prunes past 30 days, and supports restore + undo", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "khata-hist-"));
  const prevDir = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    // Save 35 consecutive days, plus a duplicate on the last day.
    const startMs = Date.parse("2026-10-01T00:00:00Z");
    let latestDay = "";
    for (let i = 0; i < 35; i++) {
      const day = new Date(startMs + i * 86400_000).toISOString().slice(0, 10);
      latestDay = day;
      const snap = makeSnapshot(day, `Day ${i + 1}`, i + 1);
      await writeStateJson("books.json", snap);
      await saveDailyHistory(snap);
    }
    // Second sync on same day overwrites that day's copy rather than creating a second entry.
    const updatedLatest = makeSnapshot(latestDay, "Latest Updated", 99);
    await writeStateJson("books.json", updatedLatest);
    await saveDailyHistory(updatedLatest);

    const { entries, undo } = await listHistory();
    assert.equal(entries.length, MAX_HISTORY_DAYS);
    assert.equal(entries[0].day, latestDay);
    assert.equal(entries[0].company, "Latest Updated");
    assert.equal(entries[0].ledgers, 99);
    // Oldest 5 days (Oct 1..5) must be pruned; oldest remaining is Oct 6 (index 5 -> Day 6).
    assert.equal(entries[entries.length - 1].day, "2026-10-06");
    assert.equal(undo, null);

    // Restore an older copy.
    const restoreRes = await restoreHistoryDay("2026-10-10");
    assert.deepEqual(restoreRes, { ok: true, day: "2026-10-10" });

    const liveAfterRestore = await readStateJson("books.json");
    assert.equal(liveAfterRestore.company, "Day 10");

    const listedAfterRestore = await listHistory();
    assert.ok(listedAfterRestore.undo);
    assert.equal(listedAfterRestore.undo.restoredDay, "2026-10-10");
    assert.equal(listedAfterRestore.undo.company, "Latest Updated");

    // Undo restores the books that were live right before the restore.
    const undoRes = await undoRestore();
    assert.equal(undoRes.ok, true);
    const liveAfterUndo = await readStateJson("books.json");
    assert.equal(liveAfterUndo.company, "Latest Updated");
    const listedAfterUndo = await listHistory();
    assert.equal(listedAfterUndo.undo, null);

    // Rejects traversal / invalid day strings.
    const bad = await restoreHistoryDay("../books");
    assert.equal(bad.ok, false);
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed history write does not fail the sync", async () => {
  const brokenStore = {
    read: async () => null,
    write: async () => {
      throw new Error("disk full");
    },
    del: async () => {},
    list: async () => [],
  };
  const ok = await recordHistorySafe(makeSnapshot("2026-12-15"), brokenStore);
  assert.equal(ok, false);
});

test("the history list opens the index, not every copy", async () => {
  const files = new Map();
  const reads = [];
  const store = {
    read: async (k) => (reads.push(k), files.get(k) ?? null),
    write: async (k, v) => void files.set(k, v),
    del: async (k) => void files.delete(k),
    list: async (p) => [...files.keys()].filter((k) => k.startsWith(p)),
  };
  for (const day of ["2026-12-01", "2026-12-02"]) await saveDailyHistory(makeSnapshot(day), store);
  reads.length = 0;
  assert.equal((await listHistory(store)).entries.length, 2);
  assert.ok(!reads.some((k) => /\d{4}-\d{2}-\d{2}/.test(k)), reads.join());
});
