// CSV export formatting and formula-injection neutralisation. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, partyDetail } from "../lib/analytics.ts";
import {
  buildCsv,
  csvCell,
  exportOpenBillsCsv,
  exportPartiesCsv,
  exportStatementCsv,
  safeFilename,
} from "../lib/export.ts";

test("csvCell neutralises formula-leading strings without turning real negative numbers into text", () => {
  // Real numbers (including negative numbers) stay plain numbers.
  assert.equal(csvCell(0), "0");
  assert.equal(csvCell(12500), "12500");
  assert.equal(csvCell(-12500), "-12500");
  assert.equal(csvCell(-45.5), "-45.5");

  // Dangerous string prefixes are neutralised with a leading single quote.
  assert.equal(csvCell("=SUM(A1:A5)"), "'=SUM(A1:A5)");
  assert.equal(csvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("@SUM(1,2)"), `"'@SUM(1,2)"`);
  assert.equal(csvCell("\t=1+1"), "'\t=1+1");
  assert.equal(csvCell("\r=1+1"), `"'` + "\r=1+1" + `"`);

  // Safe strings, quotes, and commas follow RFC 4180.
  assert.equal(csvCell("Normal Name"), "Normal Name");
  assert.equal(csvCell('Acme, "India"'), '"Acme, ""India"""');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(undefined), "");
});

test("parties, open bills, and statement CSV exports include BOM, headers, and safe cells", () => {
  const books = {
    format: 2,
    company: "Demo",
    synced_at: "2026-12-15T10:00:00+05:30",
    isSample: false,
    period: { from: "2026-04-01", to: "2026-12-15" },
    ledgers: [
      { name: "=Evil Brand", groups: ["Sundry Debtors"], opening_balance: 0, closing_balance: -50000 },
      { name: "Advance Client", groups: ["Sundry Debtors"], opening_balance: 0, closing_balance: 20000 },
      { name: "Creator One", groups: ["Influencers"], opening_balance: 0, closing_balance: 30000 },
    ],
    vouchers: [
      {
        guid: "v1",
        date: "2026-11-01",
        type: "Sales",
        base_type: "Sales",
        number: "INV/1",
        narration: "+HYPERLINK(evil)",
        entries: [{ ledger: "=Evil Brand", amount: -50000 }],
      },
      {
        guid: "v2",
        date: "2026-11-02",
        type: "Receipt",
        base_type: "Receipt",
        number: "RCT/1",
        entries: [{ ledger: "Advance Client", amount: 20000 }],
      },
      {
        guid: "v3",
        date: "2026-11-05",
        type: "Purchase",
        base_type: "Purchase",
        number: "BILL/1",
        entries: [{ ledger: "Creator One", amount: 30000 }],
      },
    ],
    bills: [
      { kind: "receivable", party: "=Evil Brand", ref: "INV/1", date: "2026-11-01", due_date: "2026-12-01", pending: 50000 },
      { kind: "payable", party: "Creator One", ref: "BILL/1", date: "2026-11-05", due_date: "2026-11-20", pending: 30000 },
    ],
  };

  const report = buildReport(books);
  const clientsCsv = exportPartiesCsv(report.customers, {
    party: "Client",
    billed: "Invoiced",
    settled: "Received",
    outstanding: "Outstanding",
    lastSettled: "Last payment",
  });
  assert.ok(clientsCsv.startsWith("\uFEFF"));
  assert.ok(clientsCsv.includes("'=Evil Brand,50000,0,50000"));
  // Advance Client has negative outstanding (-20000), which must stay numeric!
  assert.ok(clientsCsv.includes("Advance Client,0,20000,-20000,"));

  const billsCsv = exportOpenBillsCsv(report);
  assert.ok(billsCsv.includes("To receive,'=Evil Brand,INV/1"));
  assert.ok(billsCsv.includes("To pay,Creator One,BILL/1"));

  const detail = partyDetail(books, "=Evil Brand");
  assert.ok(detail);
  const stmtCsv = exportStatementCsv(detail.lines, detail.opening);
  assert.ok(stmtCsv.includes("'+HYPERLINK(evil)"));
  assert.ok(stmtCsv.includes(",Opening balance,,,,,0"));

  assert.equal(safeFilename('a/b\\c "test"'), "a-b-c-test");
  assert.equal(buildCsv([["a", -5]]), "\uFEFFa,-5\r\n");
});
