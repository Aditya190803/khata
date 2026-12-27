// Campaign / cost centre profit calculations and unallocated tracking. Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildReport } from "../lib/analytics.ts";
import { buildCostCentreReport, hasCostCentres } from "../lib/cost-centres.ts";

const DEBTORS = ["Sundry Debtors", "Current Assets"];
const INFLUENCERS = ["Influencers", "Sundry Creditors", "Current Liabilities"];

test("hasCostCentres returns false when no cost centres exist and true when present", () => {
  const empty = {
    format: 2,
    company: "No CC",
    synced_at: "2026-12-15T10:00:00+05:30",
    isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" },
    ledgers: [{ name: "Client A", groups: DEBTORS, opening_balance: 0, closing_balance: -10000 }],
    vouchers: [
      {
        guid: "v1",
        date: "2026-11-01",
        type: "Sales",
        base_type: "Sales",
        number: "S1",
        entries: [{ ledger: "Client A", amount: -10000 }],
      },
    ],
    bills: null,
  };
  assert.equal(hasCostCentres(empty), false);
});

test("buildCostCentreReport computes profit per cost centre and tracks unallocated amounts openly", () => {
  const books = {
    format: 2,
    company: "Agency",
    synced_at: "2026-12-15T10:00:00+05:30",
    isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" },
    ledgers: [
      { name: "Brand A", groups: DEBTORS, opening_balance: 0, closing_balance: -300000 },
      { name: "Creator 1", groups: INFLUENCERS, opening_balance: 0, closing_balance: 140000 },
      { name: "Advertising Services", groups: ["Sales Accounts"], opening_balance: 0, closing_balance: 300000 },
      { name: "Influencer Fees", groups: ["Purchase Accounts"], opening_balance: 0, closing_balance: -140000 },
    ],
    vouchers: [
      // Allocated on revenue line.
      {
        guid: "v1",
        date: "2026-10-01",
        type: "Sales",
        base_type: "Sales",
        number: "INV/1",
        entries: [
          { ledger: "Brand A", amount: -200000 },
          {
            ledger: "Advertising Services",
            amount: 200000,
            cost_centres: [{ name: "Diwali Launch", amount: 200000 }],
          },
        ],
      },
      // Allocated on expense line.
      {
        guid: "v2",
        date: "2026-10-05",
        type: "Purchase",
        base_type: "Purchase",
        number: "BILL/1",
        entries: [
          { ledger: "Creator 1", amount: 110000 },
          {
            ledger: "Influencer Fees",
            amount: -110000,
            cost_centres: [{ name: "Diwali Launch", amount: -110000 }],
          },
        ],
      },
      // Unallocated billing.
      {
        guid: "v3",
        date: "2026-11-01",
        type: "Sales",
        base_type: "Sales",
        number: "INV/2",
        entries: [
          { ledger: "Brand A", amount: -100000 },
          { ledger: "Advertising Services", amount: 100000 },
        ],
      },
      // Unallocated cost.
      {
        guid: "v4",
        date: "2026-11-05",
        type: "Purchase",
        base_type: "Purchase",
        number: "BILL/2",
        entries: [
          { ledger: "Creator 1", amount: 30000 },
          { ledger: "Influencer Fees", amount: -30000 },
        ],
      },
    ],
    bills: null,
  };

  assert.equal(hasCostCentres(books), true);
  const r = buildCostCentreReport(books);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].name, "Diwali Launch");
  assert.equal(r.rows[0].revenue, 200000);
  assert.equal(r.rows[0].cost, 110000);
  assert.equal(r.rows[0].profit, 90000);
  assert.equal(r.rows[0].marginPct, 45);

  assert.equal(r.unallocated.revenue, 100000);
  assert.equal(r.unallocated.cost, 30000);
  assert.equal(r.unallocated.profit, 70000);

  assert.equal(r.totals.revenue, 300000);
  assert.equal(r.totals.cost, 140000);
  assert.equal(r.totals.profit, 160000);
});

test("sample books include cost centres, unallocated amounts, and reconcile with FY totals", () => {
  const sample = { ...JSON.parse(readFileSync("tests/fixtures/agency.json", "utf8")), isSample: true };
  assert.equal(hasCostCentres(sample), true);
  const cc = buildCostCentreReport(sample);
  const main = buildReport(sample);

  assert.ok(cc.rows.length > 5);
  assert.ok(cc.unallocated.revenue > 0);
  assert.ok(cc.unallocated.cost > 0);
  assert.ok(Math.abs(cc.totals.revenue - main.totals.invoicedFY) < 1);
  assert.ok(Math.abs(cc.totals.cost - main.totals.supplierBilledFY) < 1);
});

test("GST and TDS are left out of profit and never look unallocated", () => {
  const cc = [{ name: "Shops", amount: 1000 }];
  const books = {
    format: 2, company: "Shop", synced_at: "2026-12-15T10:00:00+05:30", isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" },
    ledgers: [
      { name: "Buyer", groups: DEBTORS, opening_balance: 0, closing_balance: -1180 },
      { name: "Maker", groups: ["Sundry Creditors"], opening_balance: 0, closing_balance: 696 },
      { name: "Output GST", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 180 },
      { name: "Input GST", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: -108 },
      { name: "TDS 194C", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 12 },
    ],
    vouchers: [
      { guid: "1", date: "2026-10-01", type: "Sales", base_type: "Sales", number: "1", entries: [
        { ledger: "Buyer", amount: -1180 }, { ledger: "Sales", amount: 1000, cost_centres: cc }, { ledger: "Output GST", amount: 180 }] },
      { guid: "2", date: "2026-10-02", type: "Purchase", base_type: "Purchase", number: "2", entries: [
        { ledger: "Maker", amount: 696 }, { ledger: "TDS 194C", amount: 12 }, { ledger: "Input GST", amount: -108 },
        { ledger: "Purchases", amount: -600, cost_centres: [{ name: "Shops", amount: -600 }] }] },
    ],
    bills: null,
  };
  const r = buildCostCentreReport(books, {});
  assert.deepEqual(r.rows.map((x) => [x.name, x.revenue, x.cost, x.profit]), [["Shops", 1000, 600, 400]]);
  assert.deepEqual([r.unallocated.revenue, r.unallocated.cost], [0, 0]);
});

test("the sample books balance and match their own totals", () => {
  const sample = { ...JSON.parse(readFileSync("data/sample.json", "utf8")), isSample: true };
  for (const v of [...sample.vouchers, ...sample.prior_vouchers]) {
    assert.ok(Math.abs(v.entries.reduce((s, e) => s + e.amount, 0)) < 0.01, v.number);
  }
  const r = buildReport(sample, undefined, {});
  assert.deepEqual(r.mismatched, []);
  assert.equal(r.estimatedParties, 0);
  assert.ok(r.comparison);
  assert.equal(r.words.customers, "customers");
});
