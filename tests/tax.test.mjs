// GST, TDS, and unrecognised Duties & Taxes summary tests. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTaxReport, classifyDutyLedger } from "../lib/tax.ts";

test("classifyDutyLedger matches GST and TDS carefully and leaves unknown duties under their own names", () => {
  for (const name of ["GST Payable", "Output CGST 9%", "Input SGST @ 9%", "IGST", "UTGST", "CGST - 9%"]) {
    assert.equal(classifyDutyLedger(name), "gst", name);
  }
  for (const name of ["TDS Payable", "TDS 194J", "TDS on Professional Fees", "Tax Deducted at Source"]) {
    assert.equal(classifyDutyLedger(name), "tds", name);
  }
  for (const name of ["Professional Tax", "TCS Payable", "Custom Duty", "August Levy", "Labour Welfare Fund"]) {
    assert.equal(classifyDutyLedger(name), "other", name);
  }
});

test("buildTaxReport splits sales, purchases, payments, balance, months, unrecognised duties, and party links", () => {
  const books = {
    format: 2,
    company: "Demo",
    synced_at: "2026-12-15T10:00:00+05:30",
    isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" },
    ledgers: [
      { name: "Acme Brand", groups: ["Sundry Debtors"], opening_balance: 0, closing_balance: -118000 },
      { name: "Riya", groups: ["Influencers", "Sundry Creditors"], opening_balance: 0, closing_balance: 45000 },
      { name: "Output CGST 9%", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 3820 },
      { name: "Input CGST", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 0 },
      { name: "Output SGST 9%", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 9000 },
      { name: "TDS 194J", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 5000 },
      { name: "Professional Tax", groups: ["Duties & Taxes"], opening_balance: 0, closing_balance: 2500 },
      { name: "Current Account", groups: ["Bank Accounts"], opening_balance: -100000, closing_balance: -95000 },
    ],
    vouchers: [
      {
        guid: "v1",
        date: "2026-11-10",
        type: "Sales",
        base_type: "Sales",
        number: "INV/1",
        entries: [
          { ledger: "Acme Brand", amount: -118000 },
          { ledger: "Output CGST 9%", amount: 9000 },
          { ledger: "Output SGST 9%", amount: 9000 },
        ],
      },
      {
        guid: "v2",
        date: "2026-11-15",
        type: "Journal",
        base_type: "Journal",
        number: "JRN/1",
        entries: [
          { ledger: "Riya", amount: -5000 },
          { ledger: "TDS 194J", amount: 5000 },
        ],
      },
      {
        guid: "v3",
        date: "2026-11-20",
        type: "Payment",
        base_type: "Payment",
        number: "PMT/1",
        entries: [
          { ledger: "Output CGST 9%", amount: -5000 },
          { ledger: "Current Account", amount: 5000 },
        ],
      },
      {
        guid: "v5",
        date: "2026-11-25",
        type: "Purchase",
        base_type: "Purchase",
        number: "PUR/1",
        entries: [
          { ledger: "Riya", amount: 1180 },
          { ledger: "Input CGST", amount: -180 },
        ],
      },
      // Setting purchase tax off against sales tax changes no total.
      {
        guid: "v6",
        date: "2026-11-30",
        type: "Journal",
        base_type: "Journal",
        number: "SET/1",
        entries: [
          { ledger: "Output CGST 9%", amount: -180 },
          { ledger: "Input CGST", amount: 180 },
        ],
      },
      {
        guid: "v4",
        date: "2026-12-01",
        type: "Journal",
        base_type: "Journal",
        number: "PT/1",
        entries: [{ ledger: "Professional Tax", amount: 2500 }],
      },
    ],
    bills: null,
  };

  const r = buildTaxReport(books);
  assert.equal(r.hasAnyDutyLedger, true);
  assert.equal(r.gst.sales, 18000);
  assert.equal(r.gst.purchases, -180);
  assert.equal(r.gst.paid, -5000);
  assert.equal(r.gst.journals, 0);
  assert.equal(r.gst.balance, 12820);
  assert.equal(r.gst.opening + r.gst.sales + r.gst.purchases + r.gst.paid + r.gst.journals, r.gst.balance);

  assert.equal(r.tds.journals, 5000);
  assert.equal(r.tds.paid, 0);
  assert.equal(r.tds.balance, 5000);

  // Unrecognised duty ledger kept under its own name.
  assert.deepEqual(r.other.map((l) => [l.name, l.journals]), [["Professional Tax", 2500]]);

  const nov = r.months.find((m) => m.key === "2026-11");
  assert.equal(nov.gst.sales, 18000);
  assert.equal(nov.gst.purchases, -180);
  assert.equal(nov.gst.paid, -5000);
  assert.equal(nov.tds.journals, 5000);

  const invEntry = r.entries.find((e) => e.number === "INV/1" && e.ledger === "Output CGST 9%");
  assert.ok(invEntry);
  assert.deepEqual(invEntry.parties, [{ name: "Acme Brand", linkable: true }]);

  const tdsEntry = r.entries.find((e) => e.number === "JRN/1");
  assert.ok(tdsEntry);
  assert.deepEqual(tdsEntry.parties, [{ name: "Riya", linkable: true }]);
});
