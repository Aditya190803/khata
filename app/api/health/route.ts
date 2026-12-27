import { evaluateHealth } from "@/lib/health";
import { readLiveBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

// Public health endpoint for uptime monitors.
// Returns HTTP 200 for "ok" and HTTP 503 for "stale" or "never synced",
// and never exposes company names, timestamps, or figures.
export async function GET() {
  const live = await readLiveBooks();
  const health = evaluateHealth(live);
  return Response.json(
    { status: health.status },
    { status: health.httpStatus, headers: { "Cache-Control": "no-store" } },
  );
}
