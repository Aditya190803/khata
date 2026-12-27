// Large books, gzip sync decoding, size caps, and buildReport performance. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { buildReport } from "../lib/analytics.ts";
import { isAuthorisedSync, parseSyncBody } from "../lib/sync.ts";

const DEBTORS = ["Sundry Debtors", "Current Assets"];
const INFLUENCERS = ["Influencers", "Sundry Creditors", "Current Liabilities"];

function generateFullYearBooks(voucherCount = 20000) {
  const clientNames = Array.from({ length: 40 }, (_, i) => `Client ${String(i + 1).padStart(2, "0")} Pvt Ltd`);
  const influencerNames = Array.from({ length: 80 }, (_, i) => `Creator ${String(i + 1).padStart(3, "0")}`);
  const moved = new Map();
  const addMove = (ledger, amount) => moved.set(ledger, (moved.get(ledger) ?? 0) + amount);

  const vouchers = [];
  const bills = [];
  const startMs = Date.parse("2026-04-01T00:00:00Z");
  const spanDays = 364;

  for (let i = 0; i < voucherCount; i++) {
    const dayOffset = Math.floor((i * spanDays) / voucherCount);
    const date = new Date(startMs + dayOffset * 86400000).toISOString().slice(0, 10);
    const kind = i % 4;
    let base_type;
    let entries;
    let number;
    if (kind === 0) {
      base_type = "Sales";
      const party = clientNames[i % clientNames.length];
      const amt = 50000 + (i % 20) * 2500;
      entries = [
        { ledger: party, amount: -amt },
        { ledger: "Advertising Services", amount: amt },
      ];
      number = `INV/26-27/${i + 1}`;
      if (i >= voucherCount - 200) {
        const dueDate = new Date(startMs + (dayOffset + 30) * 86400000).toISOString().slice(0, 10);
        bills.push({ kind: "receivable", party, ref: number, date, due_date: dueDate, pending: amt });
      }
    } else if (kind === 1) {
      base_type = "Receipt";
      const party = clientNames[(i - 1) % clientNames.length];
      const amt = 45000 + (i % 20) * 2000;
      entries = [
        { ledger: party, amount: amt },
        { ledger: "Current Account", amount: -amt },
      ];
      number = `RCT/26-27/${i + 1}`;
    } else if (kind === 2) {
      base_type = "Purchase";
      const party = influencerNames[i % influencerNames.length];
      const amt = 20000 + (i % 15) * 1000;
      entries = [
        { ledger: party, amount: amt },
        { ledger: "Influencer Fees", amount: -amt },
      ];
      number = `BILL/26-27/${i + 1}`;
      if (i >= voucherCount - 200) {
        const dueDate = new Date(startMs + (dayOffset + 15) * 86400000).toISOString().slice(0, 10);
        bills.push({ kind: "payable", party, ref: number, date, due_date: dueDate, pending: amt });
      }
    } else {
      base_type = "Payment";
      const party = influencerNames[(i - 1) % influencerNames.length];
      const amt = 18000 + (i % 15) * 1000;
      entries = [
        { ledger: party, amount: -amt },
        { ledger: "Current Account", amount: amt },
      ];
      number = `PMT/26-27/${i + 1}`;
    }
    for (const e of entries) addMove(e.ledger, e.amount);
    vouchers.push({
      guid: `fy-${String(i + 1).padStart(6, "0")}`,
      date,
      type: base_type,
      base_type,
      number,
      narration: `Campaign entry ${i + 1}`,
      entries,
    });
  }

  const mkLedger = (name, groups, opening = 0) => ({
    name,
    groups,
    opening_balance: opening,
    closing_balance: opening + (moved.get(name) ?? 0),
  });

  const ledgers = [
    ...clientNames.map((n) => mkLedger(n, DEBTORS)),
    ...influencerNames.map((n) => mkLedger(n, INFLUENCERS)),
    mkLedger("Current Account", ["Bank Accounts", "Current Assets"], -5000000),
    mkLedger("Advertising Services", ["Sales Accounts"]),
    mkLedger("Influencer Fees", ["Purchase Accounts"]),
  ];

  return {
    format: 2,
    company: "Full Year Agency LLP",
    synced_at: "2027-03-31T18:00:00+05:30",
    period: { from: "2026-04-01", to: "2027-03-31" },
    ledgers,
    vouchers,
    bills,
  };
}

test("full-year 20,000-voucher books: gzip size fits under Vercel 4.5 MB limit, syncs, and builds report quickly", async () => {
  const payload = generateFullYearBooks(20000);
  const rawJson = Buffer.from(JSON.stringify(payload), "utf8");
  const gzipped = gzipSync(rawJson, { level: 6 });

  assert.ok(rawJson.byteLength > 4.5 * 1024 * 1024, `expected raw JSON > 4.5 MB, got ${rawJson.byteLength}`);
  assert.ok(gzipped.byteLength < 4.5 * 1024 * 1024, `expected gzipped JSON < 4.5 MB, got ${gzipped.byteLength}`);

  const req = new Request("http://localhost/api/tally/sync", {
    method: "POST",
    headers: { "content-type": "application/json", "content-encoding": "gzip" },
    body: gzipped,
  });
  const parsed = await parseSyncBody(req);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.payload.vouchers.length, 20000);
  assert.equal(parsed.unpackedBytes, rawJson.byteLength);

  const t0 = performance.now();
  const report = buildReport({ ...parsed.payload, isSample: false });
  const elapsedMs = performance.now() - t0;

  assert.equal(report.mismatched.length, 0);
  assert.equal(report.clients.length, 40);
  assert.equal(report.influencers.length, 80);
  assert.equal(report.months.length, 12);
  assert.ok(report.totals.invoicedFY > 0);
  assert.ok(elapsedMs < 3000, `buildReport took ${elapsedMs.toFixed(1)}ms on 20,000 vouchers`);
});

test("parseSyncBody accepts plain JSON as well as gzip", async () => {
  const small = generateFullYearBooks(20);
  const req = new Request("http://localhost/api/tally/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(small),
  });
  const res = await parseSyncBody(req);
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.payload.vouchers.length, 20);
});

test("parseSyncBody caps unpacked gzip size and rejects invalid gzip or encoding", async () => {
  // 2 MB of spaces compresses to ~2 KB, simulating a gzip bomb against a 64 KB cap.
  const bomb = gzipSync(Buffer.alloc(2 * 1024 * 1024, 0x20));
  assert.ok(bomb.byteLength < 10_000);

  const bombReq = new Request("http://localhost/api/tally/sync", {
    method: "POST",
    headers: { "content-encoding": "gzip" },
    body: bomb,
  });
  const bombRes = await parseSyncBody(bombReq, 64 * 1024);
  assert.equal(bombRes.ok, false);
  if (!bombRes.ok) assert.equal(bombRes.status, 413);

  const plainTooBig = new Request("http://localhost/api/tally/sync", {
    method: "POST",
    body: "x".repeat(2000),
  });
  const plainRes = await parseSyncBody(plainTooBig, 1000);
  assert.equal(plainRes.ok, false);
  if (!plainRes.ok) assert.equal(plainRes.status, 413);

  const badGzip = new Request("http://localhost/api/tally/sync", {
    method: "POST",
    headers: { "content-encoding": "gzip" },
    body: Buffer.from("not-gzip-bytes"),
  });
  const badGzipRes = await parseSyncBody(badGzip);
  assert.equal(badGzipRes.ok, false);
  if (!badGzipRes.ok) assert.equal(badGzipRes.status, 400);

  const badEnc = new Request("http://localhost/api/tally/sync", {
    method: "POST",
    headers: { "content-encoding": "br" },
    body: "{}",
  });
  const badEncRes = await parseSyncBody(badEnc);
  assert.equal(badEncRes.ok, false);
  if (!badEncRes.ok) assert.equal(badEncRes.status, 415);
});

test("token check runs before unpacking", () => {
  assert.equal(isAuthorisedSync("Bearer secret-1", "secret-1"), true);
  assert.equal(isAuthorisedSync("Bearer wrong", "secret-1"), false);
  assert.equal(isAuthorisedSync(null, "secret-1"), false);
  assert.equal(isAuthorisedSync("Bearer secret-1", ""), false);
});
