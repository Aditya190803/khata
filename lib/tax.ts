import { buildReport, fyLabel, fyStartFor } from "./analytics.ts";
import type { Books, Ledger } from "./types.ts";

// What the Duties & Taxes ledgers say about GST and TDS. Amounts are split by the kind of voucher,
// not by ledger name, because every CA names the ledgers differently.

export type TaxCategory = "gst" | "tds" | "other";

const GST_RE = /(?:^|[^a-z])(?:c|s|i|ut)?gst(?:[^a-z]|$)/i;
const TDS_RE = /(?:^|[^a-z])(?:tds|tax\s+deducted\s+at\s+source)(?:[^a-z]|$)/i;

const DEFAULT_TAX_GROUPS = ["Duties & Taxes"];

export function taxGroups(env: Record<string, string | undefined> = process.env): string[] {
  const groups = (env.TAX_GROUPS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return groups.length > 0 ? groups : DEFAULT_TAX_GROUPS;
}

export function isDutyLedger(ledger: Ledger, groups = taxGroups()): boolean {
  const lowered = new Set(groups.map((g) => g.toLowerCase()));
  return ledger.groups.some((g) => lowered.has(g.toLowerCase()));
}

/** Whole words only. Anything that isn't plainly GST or TDS is "other", shown under its own name. */
export function classifyDutyLedger(name: string): TaxCategory {
  if (GST_RE.test(name)) return "gst";
  if (TDS_RE.test(name)) return "tds";
  return "other";
}

/** Where a tax amount came from. */
type Source = "sales" | "purchases" | "paid" | "journals";

function sourceOf(baseType: string): Source {
  const t = baseType.toLowerCase();
  if (t === "sales" || t === "credit note") return "sales";
  if (t === "purchase" || t === "debit note") return "purchases";
  if (t === "payment" || t === "receipt" || t === "contra") return "paid";
  return "journals";
}

/** Tally's sign throughout: positive raises what you owe the government, negative lowers it. */
export type TaxMovement = Record<Source, number>;

const none = (): TaxMovement => ({ sales: 0, purchases: 0, paid: 0, journals: 0 });

export type TaxLedgerRow = TaxMovement & { name: string; category: TaxCategory; opening: number; balance: number };

export type TaxMonthRow = { key: string; gst: TaxMovement; tds: TaxMovement };

export type TaxEntryRow = {
  date: string;
  type: string;
  number: string;
  ledger: string;
  category: TaxCategory;
  amount: number;
  /** linkable: has its own page. */
  parties: { name: string; linkable: boolean }[];
};

export type TaxReport = ReturnType<typeof buildTaxReport>;

function total(ledgers: TaxLedgerRow[]) {
  const add = (key: Source | "opening" | "balance") => ledgers.reduce((s, l) => s + l[key], 0);
  return {
    ledgers,
    opening: add("opening"),
    sales: add("sales"),
    purchases: add("purchases"),
    paid: add("paid"),
    journals: add("journals"),
    balance: add("balance"),
  };
}

export function buildTaxReport(books: Books, groups = taxGroups()) {
  const asOf = books.synced_at.slice(0, 10);
  const fyStart = fyStartFor(asOf);
  const main = buildReport(books);
  const partyNames = new Set([...main.customers, ...main.suppliers].map((p) => p.name));

  const duties = new Map<string, TaxLedgerRow>();
  for (const l of books.ledgers) {
    if (!isDutyLedger(l, groups)) continue;
    duties.set(l.name, {
      name: l.name,
      category: classifyDutyLedger(l.name),
      opening: l.opening_balance,
      balance: l.closing_balance,
      ...none(),
    });
  }

  const months: TaxMonthRow[] = main.months.map((m) => ({ key: m.key, gst: none(), tds: none() }));
  const monthByKey = new Map(months.map((m) => [m.key, m]));
  const entries: TaxEntryRow[] = [];

  for (const v of books.vouchers) {
    if (v.date < fyStart || v.date > asOf) continue;
    const taxLines = v.entries.filter((e) => e.amount && duties.has(e.ledger));
    if (taxLines.length === 0) continue;

    const others = [...new Set(v.entries.map((e) => e.ledger))].filter((name) => !duties.has(name));
    const known = others.filter((name) => partyNames.has(name));
    const parties = (known.length > 0 ? known : others.slice(0, 2)).map((name) => ({ name, linkable: partyNames.has(name) }));

    const source = sourceOf(v.base_type);
    for (const line of taxLines) {
      const row = duties.get(line.ledger)!;
      row[source] += line.amount;
      if (row.category !== "other") {
        const month = monthByKey.get(v.date.slice(0, 7));
        if (month) month[row.category][source] += line.amount;
      }
      entries.push({
        date: v.date,
        type: v.type,
        number: v.number,
        ledger: row.name,
        category: row.category,
        amount: line.amount,
        parties,
      });
    }
  }
  entries.sort((a, b) => b.date.localeCompare(a.date) || Math.abs(b.amount) - Math.abs(a.amount));

  const rows = [...duties.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    company: books.company,
    asOf,
    fyLabel: fyLabel(fyStart),
    hasAnyDutyLedger: rows.length > 0,
    gst: total(rows.filter((r) => r.category === "gst")),
    tds: total(rows.filter((r) => r.category === "tds")),
    other: rows.filter((r) => r.category === "other"),
    months,
    entries,
  };
}
