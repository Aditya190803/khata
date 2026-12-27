import { saveSync } from "@/lib/store";
import { isAuthorisedSync, parseSyncBody } from "@/lib/sync";

// Receives pushes from agent/tally_sync.py:
//   POST /api/tally/sync   Authorization: Bearer $SYNC_TOKEN   body: SyncPayload JSON (plain or gzip)

export async function POST(req: Request) {
  if (!process.env.SYNC_TOKEN) {
    return Response.json({ error: "SYNC_TOKEN is not set on the server" }, { status: 503 });
  }
  // Check token BEFORE reading or unpacking the body.
  if (!isAuthorisedSync(req.headers.get("authorization"))) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  const result = await parseSyncBody(req);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  const { payload } = result;
  await saveSync(payload);
  return Response.json({
    ok: true,
    ledgers: payload.ledgers.length,
    vouchers: payload.vouchers.length,
    bills: payload.bills?.length ?? null,
  });
}
