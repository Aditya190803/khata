import { timingSafeEqual } from "node:crypto";
import { gunzipSync } from "node:zlib";
import type { SyncPayload } from "./types.ts";

// Default cap on the unpacked JSON snapshot: comfortably fits a full year of books
// (even 20k+ vouchers) while blocking gzip bombs from filling server memory.
export const DEFAULT_MAX_UNPACKED_BYTES = 50 * 1024 * 1024;

export function maxUnpackedBytes(): number {
  const raw = process.env.MAX_SYNC_BYTES;
  if (!raw) return DEFAULT_MAX_UNPACKED_BYTES;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_MAX_UNPACKED_BYTES;
}

export function tokensMatch(givenToken: string, expectedToken: string): boolean {
  const given = Buffer.from(givenToken);
  const want = Buffer.from(expectedToken);
  return given.length === want.length && timingSafeEqual(given, want);
}

export function extractBearer(header: string | null): string | null {
  if (!header || !header.startsWith("Bearer ")) return null;
  return header.slice(7);
}

export function isAuthorisedSync(header: string | null, expectedToken = process.env.SYNC_TOKEN): boolean {
  if (!expectedToken) return false;
  const given = extractBearer(header);
  if (given === null) return false;
  return tokensMatch(given, expectedToken);
}

const isNumber = (n: unknown) => typeof n === "number" && Number.isFinite(n);

const isValidEntry = (e: unknown): boolean => {
  const x = e as { amount?: unknown; cost_centres?: unknown };
  if (!x || !isNumber(x.amount)) return false;
  if (x.cost_centres === undefined) return true;
  return (
    Array.isArray(x.cost_centres) &&
    x.cost_centres.every(
      (c) => !!c && typeof (c as { name?: unknown }).name === "string" && isNumber((c as { amount?: unknown }).amount),
    )
  );
};

const isValidVoucher = (v: unknown): boolean => {
  const x = v as { date?: unknown; entries?: unknown };
  return !!x && typeof x.date === "string" && Array.isArray(x.entries) && x.entries.every(isValidEntry);
};

export function isValidSyncPayload(p: unknown): p is SyncPayload {
  const x = p as SyncPayload;
  return (
    !!x &&
    x.format === 2 &&
    typeof x.company === "string" &&
    typeof x.synced_at === "string" &&
    !Number.isNaN(Date.parse(x.synced_at)) &&
    typeof x.period?.from === "string" &&
    // A real company always has ledgers. An empty list means the read went wrong.
    Array.isArray(x.ledgers) &&
    x.ledgers.length > 0 &&
    x.ledgers.every((l) => Array.isArray(l.groups) && isNumber(l.opening_balance) && isNumber(l.closing_balance)) &&
    Array.isArray(x.vouchers) &&
    x.vouchers.every(isValidVoucher) &&
    (x.prior_vouchers === undefined || (Array.isArray(x.prior_vouchers) && x.prior_vouchers.every(isValidVoucher))) &&
    (x.bills === null || (Array.isArray(x.bills) && x.bills.every((b) => isNumber(b.pending))))
  );
}

export type ParseResult =
  | { ok: true; payload: SyncPayload; unpackedBytes: number }
  | { ok: false; status: number; error: string };

async function readBodyCapped(req: Request, maxBytes: number): Promise<Buffer | null> {
  if (!req.body) {
    const ab = await req.arrayBuffer();
    return ab.byteLength > maxBytes ? null : Buffer.from(ab);
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/**
 * Decode a plain JSON or gzipped JSON sync body with a hard cap on both the
 * raw request size and the unpacked output size. Caller MUST verify the bearer
 * token before calling this function.
 */
export async function parseSyncBody(req: Request, maxBytes = maxUnpackedBytes()): Promise<ParseResult> {
  const encoding = (req.headers.get("content-encoding") ?? "").trim().toLowerCase();
  if (encoding && encoding !== "identity" && encoding !== "gzip" && encoding !== "x-gzip") {
    return { ok: false, status: 415, error: "unsupported content-encoding" };
  }

  const raw = await readBodyCapped(req, maxBytes);
  if (raw === null) {
    return { ok: false, status: 413, error: "payload too large" };
  }

  let unpacked: Buffer;
  if (encoding === "gzip" || encoding === "x-gzip") {
    try {
      unpacked = gunzipSync(raw, { maxOutputLength: maxBytes });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ERR_BUFFER_TOO_LARGE" || code === "ERR_OUT_OF_RANGE") {
        return { ok: false, status: 413, error: "unpacked payload too large" };
      }
      return { ok: false, status: 400, error: "invalid gzip body" };
    }
  } else {
    unpacked = raw;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(unpacked.toString("utf8"));
  } catch {
    return { ok: false, status: 400, error: "body is not JSON" };
  }

  if (!isValidSyncPayload(parsed)) {
    return {
      ok: false,
      status: 422,
      error: "not a format 2 snapshot with ledgers; update agent/tally_sync.py to match this server",
    };
  }

  return { ok: true, payload: parsed, unpackedBytes: unpacked.byteLength };
}
