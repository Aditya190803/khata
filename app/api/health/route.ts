import { evaluateHealth } from "@/lib/health";
import { readLiveBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

// Public health endpoint for uptime monitors.
// Returns HTTP 200 for "ok" and HTTP 503 for "stale" or "never synced",
// and never exposes company names, timestamps, or figures.
// Anyone can call it, so the books are read at most twice a minute.
const KEEP_MS = 30_000;
let last: { at: number; syncedAt: string | null } | null = null;

async function lastSync(): Promise<string | null> {
  if (!last || Date.now() - last.at > KEEP_MS) {
    last = { at: Date.now(), syncedAt: (await readLiveBooks())?.synced_at ?? null };
  }
  return last.syncedAt;
}

export async function GET() {
  const syncedAt = await lastSync();
  const health = evaluateHealth(syncedAt ? { synced_at: syncedAt } : null);
  return Response.json(
    { status: health.status },
    { status: health.httpStatus, headers: { "Cache-Control": "no-store" } },
  );
}
