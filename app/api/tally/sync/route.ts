import { timingSafeEqual } from "node:crypto";
import { saveSync } from "@/lib/store";
import type { SyncPayload } from "@/lib/types";

// Receives pushes from agent/tally_sync.py:
//   POST /api/tally/sync   Authorization: Bearer $SYNC_TOKEN   body: SyncPayload JSON

function authorised(header: string | null) {
  const token = process.env.SYNC_TOKEN;
  if (!token || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

const isNumber = (n: unknown) => typeof n === "number" && Number.isFinite(n);

function valid(p: unknown): p is SyncPayload {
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
    x.vouchers.every(
      (v) => typeof v.date === "string" && Array.isArray(v.entries) && v.entries.every((e) => isNumber(e.amount)),
    ) &&
    (x.bills === null || (Array.isArray(x.bills) && x.bills.every((b) => isNumber(b.pending))))
  );
}

export async function POST(req: Request) {
  if (!process.env.SYNC_TOKEN) {
    return Response.json({ error: "SYNC_TOKEN is not set on the server" }, { status: 503 });
  }
  if (!authorised(req.headers.get("authorization"))) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "body is not JSON" }, { status: 400 });
  }
  if (!valid(payload)) {
    return Response.json({ error: "not a format 2 snapshot with ledgers; update agent/tally_sync.py to match this server" }, { status: 422 });
  }
  await saveSync(payload);
  return Response.json({
    ok: true,
    ledgers: payload.ledgers.length,
    vouchers: payload.vouchers.length,
    bills: payload.bills?.length ?? null,
  });
}
