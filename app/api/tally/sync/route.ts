import { saveSync } from "@/lib/store";
import { parseSyncBody } from "@/lib/sync";
import { verifySyncAuth } from "@/lib/sync-token";

// Receives pushes from agent/tally_sync.py:
//   POST /api/tally/sync   Authorization: Bearer <token>   body: SyncPayload JSON (plain or gzip)

export async function POST(req: Request) {
  // Check token BEFORE reading or unpacking the body.
  const auth = await verifySyncAuth(req.headers.get("authorization"));
  if (!auth.configured) {
    return Response.json({ error: "No sync token is configured on the server" }, { status: 503 });
  }
  if (!auth.ok) {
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
