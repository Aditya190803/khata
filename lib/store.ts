import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config";
import type { Books, SyncPayload, Voucher } from "./types";

// A plain JSON file is enough for one agency. Swap this module for Postgres,
// SQLite or KV when you host it somewhere with a read-only disk.

type Stored = {
  company: string;
  synced_at: string;
  ledgers: SyncPayload["ledgers"];
  vouchers: Record<string, Voucher>;
  bills: SyncPayload["bills"] | null;
};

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
  const live = await readJson<Stored>(livePath());
  if (live) {
    return {
      company: live.company,
      syncedAt: live.synced_at,
      isSample: false,
      ledgers: live.ledgers,
      vouchers: Object.values(live.vouchers),
      bills: live.bills ?? null,
    };
  }
  const sample = await readJson<SyncPayload>(samplePath());
  if (!sample) throw new Error("No synced data and no data/sample.json. Run `npm run sample`.");
  return {
    company: sample.company,
    syncedAt: sample.synced_at,
    isSample: true,
    ledgers: sample.ledgers,
    vouchers: sample.vouchers,
    bills: sample.bills ?? null,
  };
}

/**
 * Merge one push from the sync agent. Ledgers and open bills are replaced
 * (they are point-in-time balances); vouchers are upserted by GUID, because
 * the agent only re-sends a recent date window each run.
 */
export async function saveSync(payload: SyncPayload): Promise<{ vouchers: number }> {
  const current = await readJson<Stored>(livePath());
  const vouchers: Record<string, Voucher> = current?.company === payload.company ? current.vouchers : {};

  // Anything in the window that Tally no longer returns was deleted there.
  if (payload.period) {
    const { from, to } = payload.period;
    for (const [guid, v] of Object.entries(vouchers)) {
      if (v.date && v.date >= from && v.date <= to) delete vouchers[guid];
    }
  }
  for (const v of payload.vouchers) {
    const key = v.guid || `${v.type}|${v.number}|${v.date}|${v.party}`;
    vouchers[key] = v;
  }

  const next: Stored = {
    company: payload.company,
    synced_at: payload.synced_at,
    ledgers: payload.ledgers,
    vouchers,
    bills: payload.bills ?? current?.bills ?? null,
  };

  await mkdir(dir(), { recursive: true });
  const tmp = `${livePath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(next));
  await rename(tmp, livePath());
  return { vouchers: Object.keys(vouchers).length };
}
