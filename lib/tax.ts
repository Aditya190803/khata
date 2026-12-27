import { buildReport, fyLabel, fyStartFor } from "./analytics.ts";
import type { Books, Ledger } from "./types.ts";

// GST, TDS, and unrecognised Duties & Taxes summary built from Tally ledgers and vouchers.
// Strict word-boundary matching avoids misclassifying unrelated duty ledgers.

export type TaxCategory = "gst" | "tds" | "other";

const GST_RE = /(?:^|[^a-z])(?:c|s|i|ut)?gst(?:[^a-z]|$)/i;
const TDS_RE = /(?:^|[^a-z])(?:tds|tax\s+deducted\s+at\s+source)(?:[^a-z]|$)/i;

const DEFAULT_TAX_GROUPS = ["Duties & Taxes"];

export function taxGroups(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.TAX_GROUPS;
  if (!raw) return DEFAULT_TAX_GROUPS;
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_TAX_GROUPS;
}

export function isDutyLedger(ledger: Ledger, groups = taxGroups()): boolean {
  const lowered = new Set(groups.map((g) => g.toLowerCase()));
  return ledger.groups.some((g) => lowered.has(g.toLowerCase()));
}

/**
 * Match GST and TDS ledger names carefully using word boundaries.
 * Anything not unambiguously GST or TDS returns "other" so it is shown under its own name.
 */
export function classifyDutyLedger(name: string): TaxCategory {
  if (GST_RE.test(name)) return "gst";
  if (TDS_RE.test(name)) return "tds";
  return "other";
}

export type TaxLedgerRow = {
  name: string;
  category: TaxCategory;
  opening: number;
  collected: number;
  paid: number;
  balance: number;
};

export type TaxMonthRow = {
  key: string;
  gstCollected: number;
  gstPaid: number;
  tdsCollected: number;
  tdsPaid: number;
  otherCollected: number;
  otherPaid: number;
};

export type TaxPartyRef = {
  name: string;
  linkable: boolean;
};

export type TaxEntryRow = {
  date: string;
  type: string;
  number: string;
  narration: string;
  ledger: string;
  category: TaxCategory;
  collected: number;
  paid: number;
  parties: TaxPartyRef[];
};

export type TaxBucketSummary = {
  ledgers: TaxLedgerRow[];
  collected: number;
  paid: number;
  balance: number;
};

export type TaxReport = {
  company: string;
  asOf: string;
  fyStart: string;
  fyLabel: string;
  hasAnyDutyLedger: boolean;
  gst: TaxBucketSummary;
  tds: TaxBucketSummary;
  other: TaxLedgerRow[];
  months: TaxMonthRow[];
  entries: TaxEntryRow[];
};

function summarizeBucket(ledgers: TaxLedgerRow[]): TaxBucketSummary {
  return {
    ledgers,
    collected: ledgers.reduce((s, l) => s + l.collected, 0),
    paid: ledgers.reduce((s, l) => s + l.paid, 0),
    balance: ledgers.reduce((s, l) => s + l.balance, 0),
  };
}

export function buildTaxReport(books: Books, groups = taxGroups()): TaxReport {
  const asOf = books.synced_at.slice(0, 10);
  const fyStart = fyStartFor(asOf);

  // Known party names that have their own /party/[name] page.
  const mainReport = buildReport(books);
  const partyNames = new Set([
    ...mainReport.customers.map((c) => c.name),
    ...mainReport.suppliers.map((p) => p.name),
  ]);

  const dutyLedgers = books.ledgers.filter((l) => isDutyLedger(l, groups));
  const dutyByName = new Map<string, TaxLedgerRow>();
  for (const l of dutyLedgers) {
    dutyByName.set(l.name, {
      name: l.name,
      category: classifyDutyLedger(l.name),
      opening: l.opening_balance,
      collected: 0,
      paid: 0,
      balance: l.closing_balance,
    });
  }

  // Monthly buckets across the financial year.
  const months: TaxMonthRow[] = [];
  for (let d = fyStart; d <= asOf; ) {
    months.push({
      key: d.slice(0, 7),
      gstCollected: 0,
      gstPaid: 0,
      tdsCollected: 0,
      tdsPaid: 0,
      otherCollected: 0,
      otherPaid: 0,
    });
    const [y, m] = d.split("-").map(Number);
    d = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  const monthIdx = new Map(months.map((m, i) => [m.key, i]));

  const entries: TaxEntryRow[] = [];

  for (const v of books.vouchers) {
    if (v.date < fyStart || v.date > asOf) continue;
    const dutyLines = v.entries.filter((e) => e.amount && dutyByName.has(e.ledger));
    if (dutyLines.length === 0) continue;

    // Identify parties touched by this voucher (prefer known party ledgers; fall back to non-duty counter ledgers).
    const knownParties: TaxPartyRef[] = [];
    const fallbackLedgers: TaxPartyRef[] = [];
    const seenParty = new Set<string>();
    for (const e of v.entries) {
      if (dutyByName.has(e.ledger) || seenParty.has(e.ledger)) continue;
      seenParty.add(e.ledger);
      if (partyNames.has(e.ledger)) {
        knownParties.push({ name: e.ledger, linkable: true });
      } else {
        fallbackLedgers.push({ name: e.ledger, linkable: false });
      }
    }
    const parties = knownParties.length > 0 ? knownParties : fallbackLedgers.slice(0, 2);
    const mi = monthIdx.get(v.date.slice(0, 7));

    for (const line of dutyLines) {
      const row = dutyByName.get(line.ledger)!;
      // In Tally, credit (> 0) on a Duties & Taxes ledger adds to tax collected/payable;
      // debit (< 0) is input tax credit or a tax payment/challan.
      const collected = line.amount > 0 ? line.amount : 0;
      const paid = line.amount < 0 ? -line.amount : 0;
      row.collected += collected;
      row.paid += paid;

      if (mi !== undefined) {
        const bucket = months[mi];
        if (row.category === "gst") {
          bucket.gstCollected += collected;
          bucket.gstPaid += paid;
        } else if (row.category === "tds") {
          bucket.tdsCollected += collected;
          bucket.tdsPaid += paid;
        } else {
          bucket.otherCollected += collected;
          bucket.otherPaid += paid;
        }
      }

      entries.push({
        date: v.date,
        type: v.type,
        number: v.number,
        narration: v.narration ?? "",
        ledger: row.name,
        category: row.category,
        collected,
        paid,
        parties,
      });
    }
  }

  entries.sort((a, b) => b.date.localeCompare(a.date) || b.collected + b.paid - (a.collected + a.paid));

  const allRows = [...dutyByName.values()].sort((a, b) => a.name.localeCompare(b.name));
  const gst = summarizeBucket(allRows.filter((r) => r.category === "gst"));
  const tds = summarizeBucket(allRows.filter((r) => r.category === "tds"));
  const other = allRows.filter((r) => r.category === "other");

  return {
    company: books.company,
    asOf,
    fyStart,
    fyLabel: fyLabel(fyStart),
    hasAnyDutyLedger: allRows.length > 0,
    gst,
    tds,
    other,
    months,
    entries,
  };
}
