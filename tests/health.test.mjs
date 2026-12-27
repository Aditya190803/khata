// Sync freshness, stale threshold, and /api/health status rules. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateHealth, staleAfterHours, staleThresholdLabel } from "../lib/health.ts";

const now = new Date("2026-12-16T12:00:00Z");

const sampleSync = (synced_at, isSample = false) => ({
  format: 2,
  company: "Secret Agency Name",
  synced_at,
  isSample,
  period: { from: "2026-04-01", to: "2026-12-16" },
  ledgers: [],
  vouchers: [],
  bills: null,
});

test("staleAfterHours defaults to 24 and parses positive overrides", () => {
  assert.equal(staleAfterHours({}), 24);
  assert.equal(staleAfterHours({ STALE_AFTER_HOURS: "12" }), 12);
  assert.equal(staleAfterHours({ STALE_AFTER_HOURS: "0" }), 24);
  assert.equal(staleAfterHours({ STALE_AFTER_HOURS: "-5" }), 24);
  assert.equal(staleAfterHours({ STALE_AFTER_HOURS: "abc" }), 24);
  assert.equal(staleThresholdLabel(1), "1 hour");
  assert.equal(staleThresholdLabel(24), "24 hours");
});

test("evaluateHealth distinguishes ok, stale, and never synced", () => {
  const neverNull = evaluateHealth(null, now, 24);
  assert.equal(neverNull.status, "never synced");
  assert.equal(neverNull.httpStatus, 503);
  assert.equal(neverNull.stale, false);

  const neverSample = evaluateHealth(sampleSync("2026-12-16T11:00:00Z", true), now, 24);
  assert.equal(neverSample.status, "never synced");
  assert.equal(neverSample.httpStatus, 503);
  assert.equal(neverSample.stale, false);

  const fresh = evaluateHealth(sampleSync("2026-12-16T00:00:00Z"), now, 24);
  assert.equal(fresh.status, "ok");
  assert.equal(fresh.httpStatus, 200);
  assert.equal(fresh.stale, false);

  const stale = evaluateHealth(sampleSync("2026-12-15T11:59:00Z"), now, 24);
  assert.equal(stale.status, "stale");
  assert.equal(stale.httpStatus, 503);
  assert.equal(stale.stale, true);

  // Shorter threshold marks a 6-hour-old sync stale.
  const customStale = evaluateHealth(sampleSync("2026-12-16T05:00:00Z"), now, 6);
  assert.equal(customStale.status, "stale");
  assert.equal(customStale.httpStatus, 503);
});
