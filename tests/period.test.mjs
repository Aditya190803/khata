// Date range picker resolution, period filtering, and YoY comparisons. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, fyStartFor } from "../lib/analytics.ts";
import { percentChange, periodQueryString, resolvePeriod, shiftYears } from "../lib/period.ts";

const DEBTORS = ["Sundry Debtors", "Current Assets"];
const INFLUENCERS = ["Influencers", "Sundry Creditors", "Current Liabilities"];

let seq = 0;
const v = (date, base_type, entries) => ({
  guid: `g-${++seq}`,
  date,
  type: base_type,
  base_type,
  number: `N${seq}`,
  entries: Object.entries(entries).map(([ledger, amount]) => ({ ledger, amount })),
});

function makeBooks(vouchers, prior_vouchers = undefined) {
  const moved = (name) =>
    vouchers
      .flatMap((x) => x.entries)
      .filter((e) => e.ledger === name)
      .reduce((s, e) => s + e.amount, 0);

  return {
    format: 2,
    company: "Test Co",
    synced_at: "2026-12-15T10:00:00+05:30",
    isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" },
    ledgers: [
      { name: "Brand A", groups: DEBTORS, opening_balance: 0, closing_balance: moved("Brand A") },
      { name: "Creator B", groups: INFLUENCERS, opening_balance: 0, closing_balance: moved("Creator B") },
      { name: "Bank", groups: ["Bank Accounts"], opening_balance: -500000, closing_balance: -500000 + moved("Bank") },
    ],
    vouchers,
    ...(prior_vouchers ? { prior_vouchers } : {}),
    bills: null,
  };
}

test("resolvePeriod handles presets, quarters, custom ranges, and leap years", () => {
  const asOf = "2026-12-15";
  const fyStart = fyStartFor(asOf);

  assert.equal(resolvePeriod(undefined, asOf, fyStart).from, "2026-04-01");
  assert.equal(resolvePeriod(undefined, asOf, fyStart).to, "2026-12-15");

  const month = resolvePeriod({ range: "month" }, asOf, fyStart);
  assert.equal(month.from, "2026-12-01");
  assert.equal(month.to, "2026-12-15");
  assert.equal(month.prevFrom, "2025-12-01");
  assert.equal(month.prevTo, "2025-12-15");

  const lastMonth = resolvePeriod({ range: "last-month" }, asOf, fyStart);
  assert.equal(lastMonth.from, "2026-11-01");
  assert.equal(lastMonth.to, "2026-11-30");

  // January wraps last-month to December of previous year.
  const janLast = resolvePeriod({ range: "last-month" }, "2027-01-10", "2026-04-01");
  assert.equal(janLast.from, "2026-12-01");
  assert.equal(janLast.to, "2026-12-31");

  const q3 = resolvePeriod({ range: "quarter" }, asOf, fyStart);
  assert.equal(q3.from, "2026-10-01");
  assert.equal(q3.to, "2026-12-15");
  assert.equal(q3.label, "Q3 FY 2026-27");

  const q4 = resolvePeriod({ range: "quarter" }, "2027-02-20", "2026-04-01");
  assert.equal(q4.from, "2027-01-01");
  assert.equal(q4.label, "Q4 FY 2026-27");

  const custom = resolvePeriod({ range: "custom", from: "2026-07-01", to: "2026-09-30" }, asOf, fyStart);
  assert.equal(custom.preset, "custom");
  assert.equal(custom.from, "2026-07-01");
  assert.equal(custom.to, "2026-09-30");
  assert.equal(periodQueryString(custom), "?range=custom&from=2026-07-01&to=2026-09-30");

  // Invalid custom falls back to year.
  const bad = resolvePeriod({ range: "custom", from: "2026-12-01", to: "2026-01-01" }, asOf, fyStart);
  assert.equal(bad.preset, "year");
  assert.equal(periodQueryString(bad), "");

  // Leap year clamp.
  assert.equal(shiftYears("2024-02-29", -1), "2023-02-28");
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(100, 0), null);
});

test("period filtering changes flow totals and chart months while balances stay as of now", () => {
  const books = makeBooks([
    v("2026-05-10", "Sales", { "Brand A": -100000 }),
    v("2026-05-20", "Receipt", { "Brand A": 60000, Bank: -60000 }),
    v("2026-12-05", "Sales", { "Brand A": -50000 }),
    v("2026-12-08", "Receipt", { "Brand A": 20000, Bank: -20000 }),
    v("2026-12-09", "Purchase", { "Creator B": 30000 }),
    v("2026-12-10", "Payment", { "Creator B": -10000, Bank: 10000 }),
  ]);

  const month = resolvePeriod({ range: "month" }, "2026-12-15", "2026-04-01");
  const r = buildReport(books, month);

  assert.equal(r.periodTotals.invoiced, 50000);
  assert.equal(r.periodTotals.received, 20000);
  assert.equal(r.periodTotals.paid, 10000);
  assert.equal(r.periodMonths.length, 1);
  assert.equal(r.periodMonths[0].key, "2026-12");

  // Balances remain as of now (full outstanding: 100k - 60k + 50k - 20k = 70k; payable: 20k).
  assert.equal(r.totals.toReceive, 70000);
  assert.equal(r.totals.toPay, 20000);
  assert.deepEqual(r.mismatched, []);
  // No prior-year vouchers -> comparison must be null (never zeros).
  assert.equal(r.comparison, null);
});

test("prior_vouchers enables YoY comparison without disturbing totals check or current balances", () => {
  const current = [
    v("2026-12-05", "Sales", { "Brand A": -120000 }),
    v("2026-12-08", "Receipt", { "Brand A": 90000, Bank: -90000 }),
    v("2026-12-10", "Payment", { "Creator B": -30000, Bank: 30000 }),
  ];
  const prior = [
    v("2025-12-04", "Sales", { "Brand A": -100000 }),
    v("2025-12-06", "Receipt", { "Brand A": 60000, Bank: -60000 }),
    v("2025-12-09", "Payment", { "Creator B": -20000, Bank: 20000 }),
  ];
  const books = makeBooks(current, prior);
  const month = resolvePeriod({ range: "month" }, "2026-12-15", "2026-04-01");
  const r = buildReport(books, month);

  // Totals check is completely unaffected by prior_vouchers.
  assert.deepEqual(r.mismatched, []);
  assert.equal(r.totals.invoicedFY, 120000);
  assert.equal(r.totals.receivedFY, 90000);
  assert.equal(r.totals.toReceive, 30000);

  assert.ok(r.comparison);
  assert.equal(r.comparison.invoiced, 100000);
  assert.equal(r.comparison.received, 60000);
  assert.equal(r.comparison.paid, 20000);
  assert.equal(r.comparison.invoicedChangePct, 20);
  assert.equal(r.comparison.receivedChangePct, 50);
  assert.equal(r.comparison.paidChangePct, 50);
});

test("no comparison when last year is only partly synced", () => {
  const v = (guid, date) => ({
    guid, date, type: "Sales", base_type: "Sales", number: guid,
    entries: [{ ledger: "Haldi Foods", amount: -100 }, { ledger: "Sales", amount: 100 }],
  });
  const books = makeBooks([v("a", "2026-06-01")], [v("b", "2025-06-01")]);
  const report = (from, to) =>
    buildReport(books, resolvePeriod({ range: "custom", from, to }, books.synced_at.slice(0, 10), "2026-04-01"));
  assert.ok(report("2026-04-01", "2026-12-01").comparison);
  assert.equal(report("2025-04-01", "2026-12-01").comparison, null);
  assert.equal(report("2025-04-01", "2026-12-01").entriesFrom, "2025-04-01");
});
