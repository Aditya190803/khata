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

function valid(p: unknown): p is SyncPayload {
  const x = p as SyncPayload;
  return (
    !!x &&
    typeof x.company === "string" &&
    typeof x.synced_at === "string" &&
    Array.isArray(x.ledgers) &&
    Array.isArray(x.vouchers) &&
    (x.bills === undefined || Array.isArray(x.bills))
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
    return Response.json({ error: "expected company, synced_at, ledgers[] and vouchers[]" }, { status: 422 });
  }
  const result = await saveSync(payload);
  return Response.json({
    ok: true,
    ledgers: payload.ledgers.length,
    vouchers_received: payload.vouchers.length,
    vouchers_stored: result.vouchers,
    bills: payload.bills?.length ?? null,
  });
}
