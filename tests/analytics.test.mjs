// Each case here once gave a wrong figure on the dashboard. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, partyDetail } from "../lib/analytics.ts";

const DEBTORS = ["Sundry Debtors", "Current Assets"];
const INFLUENCERS = ["Influencers", "Sundry Creditors", "Current Liabilities"];
let n = 0;
const voucher = (date, base_type, entries, type = base_type) => ({
  guid: `g${++n}`, date, type, base_type, number: `N${n}`,
  entries: Object.entries(entries).map(([ledger, amount]) => ({ ledger, amount })),
});

/** Closing balances are worked out from the entries, unless `closing` overrides them. */
function books(ledgers, vouchers, bills = null, closing = {}) {
  return {
    format: 2, company: "Test", synced_at: "2026-12-15T10:00:00+05:30", isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" }, vouchers, bills,
    ledgers: Object.entries(ledgers).map(([name, [groups, opening = 0]]) => ({
      name, groups, opening_balance: opening,
      closing_balance: closing[name] ??
        opening + vouchers.flatMap((v) => v.entries).filter((e) => e.ledger === name).reduce((s, e) => s + e.amount, 0),
    })),
  };
}
const bill = (kind, party, pending, due_date) => ({ kind, party, ref: "B1", date: "2026-09-01", due_date, pending });

test("clients and banks in subgroups are counted", () => {
  const r = buildReport(books(
    { A: [DEBTORS], B: [["Debtors - Mumbai", ...DEBTORS]], HDFC: [["Mumbai Banks", "Bank Accounts"], -500] },
    [voucher("2026-12-01", "Sales", { A: -100000 }), voucher("2026-12-01", "Sales", { B: -250000 })],
  ));
  assert.equal(r.totals.toReceive, 350000);
  assert.equal(r.totals.bank, 500);
});

test("one payment covering two influencers reaches both", () => {
  const r = buildReport(books({ Riya: [INFLUENCERS], Kabir: [INFLUENCERS] }, [
    voucher("2026-10-01", "Purchase", { Riya: 60000 }),
    voucher("2026-10-01", "Purchase", { Kabir: 40000 }),
    voucher("2026-10-10", "Payment", { Riya: -60000, Kabir: -40000, Bank: 100000 }),
  ]));
  assert.deepEqual(r.suppliers.map((i) => [i.name, i.settledFY, i.outstanding, i.overdue]).sort(),
    [["Kabir", 40000, 0, 0], ["Riya", 60000, 0, 0]]);
});

test("a TDS journal reduces what is owed instead of adding a bill", () => {
  const b = books({ Riya: [INFLUENCERS] }, [
    voucher("2026-10-01", "Journal", { Riya: 100000 }),
    voucher("2026-10-01", "Journal", { Riya: -10000, "TDS Payable": 10000 }),
  ]);
  const d = partyDetail(b, "Riya");
  assert.equal(d.row.billedFY, 100000);
  assert.equal(d.row.outstanding, 90000);
  assert.equal(d.row.overdue, 90000);
  assert.equal(d.opening, 0);
});

test("renamed voucher types follow the built-in type", () => {
  const r = buildReport(books({ A: [DEBTORS] }, [voucher("2026-12-01", "Sales", { A: -30000 }, "Tax Invoice")]));
  assert.equal(r.totals.invoicedFY, 30000);
});

test("missing or empty bill-wise data falls back and says so", () => {
  for (const bills of [null, []]) {
    const r = buildReport(books({ A: [DEBTORS] }, [voucher("2026-09-16", "Sales", { A: -100000 })], bills));
    assert.equal(r.totals.overdueReceive, 100000);
    assert.equal(r.customers[0].oldestOverdueDays, 60);
    assert.equal(r.estimatedParties, 1);
  }
});

test("a balance from before the period shows as an old open bill", () => {
  const r = buildReport(books({ A: [DEBTORS, -50000] }, [voucher("2026-12-10", "Receipt", { A: 20000 })]));
  assert.equal(r.openReceivables[0].pending, 30000);
  assert.equal(r.totals.overdueReceive, 30000);
  assert.deepEqual(r.mismatched, []);
});

test("one client's advance does not hide another's debt", () => {
  const r = buildReport(books({ A: [DEBTORS], B: [DEBTORS] }, [
    voucher("2026-12-01", "Sales", { A: -100000 }), voucher("2026-12-01", "Receipt", { B: 40000 }),
  ]));
  assert.equal(r.totals.toReceive, 100000);
  assert.equal(r.totals.advancesFromCustomers, 40000);
});

test("lateness never exceeds the balance, and an advance is not a debt", () => {
  const r = buildReport(books({ A: [DEBTORS, -60000] }, [],
    [bill("receivable", "A", 100000, "2026-10-01"), bill("receivable", "A", -40000, "2026-10-01")]));
  assert.equal(r.totals.overdueReceive, 60000);
  assert.equal(r.openReceivables.length, 1);
});

test("a refund to a client reduces what was received", () => {
  const r = buildReport(books({ A: [DEBTORS] }, [
    voucher("2026-12-01", "Receipt", { A: 50000 }), voucher("2026-12-02", "Payment", { A: -20000 }),
  ]));
  assert.equal(r.totals.receivedFY, 30000);
  assert.equal(r.activity[0].direction, "out");
});

test("missing entries are reported", () => {
  const r = buildReport(books({ A: [DEBTORS] }, [voucher("2026-12-01", "Sales", { A: -1000 })], null, { A: -9000 }));
  assert.deepEqual(r.mismatched, ["A"]);
});

test("the due-date timeline puts every open bill in one slot and adds up to the bills", () => {
  const r = buildReport(books({ A: [DEBTORS], Riya: [INFLUENCERS] }, [
    voucher("2026-09-01", "Sales", { A: -100000 }),
    voucher("2026-09-01", "Purchase", { Riya: 70000 }),
  ], [
    bill("receivable", "A", 60000, "2026-12-14"), bill("receivable", "A", 40000, "2026-12-15"),
    bill("payable", "Riya", 50000, "2026-12-22"), bill("payable", "Riya", 20000, "2026-12-23"),
  ]));
  const at = Object.fromEntries(r.timeline.map((s) => [s.key, [s.receive, s.pay]]));
  assert.deepEqual(at["late-30"], [60000, 0]);
  assert.deepEqual(at.week, [40000, 50000]);
  assert.deepEqual(at.month, [0, 20000]);
  assert.equal(r.totals.dueThisWeekPay, 50000);
  assert.equal(r.timeline.reduce((s, x) => s + x.receive, 0), 100000);
  assert.equal(r.timeline.reduce((s, x) => s + x.pay, 0), 70000);
});
