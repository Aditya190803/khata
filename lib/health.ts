import type { Books, SyncPayload } from "./types.ts";

export type HealthStatus = "ok" | "stale" | "never synced";

export const DEFAULT_STALE_HOURS = 24;

export function staleAfterHours(env: Record<string, string | undefined> = process.env): number {
  const raw = env.STALE_AFTER_HOURS;
  if (!raw) return DEFAULT_STALE_HOURS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_STALE_HOURS;
}

export function staleThresholdLabel(hours: number): string {
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

export type HealthReport = {
  status: HealthStatus;
  httpStatus: 200 | 503;
  stale: boolean;
  staleAfterHours: number;
};

/**
 * Check whether live synced books are present and fresh.
 * Returns only status and threshold, never company names or figures.
 */
export function evaluateHealth(
  books: Pick<SyncPayload | Books, "synced_at"> | null,
  now = new Date(),
  maxHours = staleAfterHours(),
): HealthReport {
  if (!books || ("isSample" in books && books.isSample)) {
    return { status: "never synced", httpStatus: 503, stale: false, staleAfterHours: maxHours };
  }
  const syncedMs = Date.parse(books.synced_at);
  const ageMs = Number.isNaN(syncedMs) ? Number.POSITIVE_INFINITY : now.getTime() - syncedMs;
  if (ageMs > maxHours * 3_600_000) {
    return { status: "stale", httpStatus: 503, stale: true, staleAfterHours: maxHours };
  }
  return { status: "ok", httpStatus: 200, stale: false, staleAfterHours: maxHours };
}
