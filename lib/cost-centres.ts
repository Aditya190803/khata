import { buildReport, fyLabel, fyStartFor } from "./analytics.ts";
import { isDutyLedger } from "./tax.ts";
import type { Books, CostAllocation, VoucherEntry } from "./types.ts";
import type { Words } from "./words.ts";

// Profit per cost centre (campaign) based on optional Tally cost centre allocations.
// Amounts on billing/cost vouchers without a cost centre are shown openly as unallocated.
// Everything is before GST and TDS: those pass through the business and are not income or cost.

export type CostCentreRow = {
  name: string;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number | null;
  voucherCount: number;
};

export type CostCentreReport = {
  company: string;
  asOf: string;
  fyStart: string;
  fyLabel: string;
  words: Words;
  hasData: boolean;
  rows: CostCentreRow[];
  unallocated: {
    revenue: number;
    cost: number;
    profit: number;
  };
  totals: {
    revenue: number;
    cost: number;
    profit: number;
    marginPct: number | null;
  };
};

export function hasCostCentres(books: Books): boolean {
  for (const v of books.vouchers) {
    for (const e of v.entries) {
      if (e.cost_centres && e.cost_centres.length > 0) return true;
    }
  }
  return false;
}

function collectAllocations(entries: VoucherEntry[]): CostAllocation[] {
  const out: CostAllocation[] = [];
  for (const e of entries) {
    if (!e.cost_centres) continue;
    for (const c of e.cost_centres) {
      if (c.name && Math.abs(c.amount) > 0.005) out.push(c);
    }
  }
  return out;
}

function margin(revenue: number, profit: number): number | null {
  if (revenue <= 0.5) return null;
  return Math.round((profit / revenue) * 100);
}

export function buildCostCentreReport(
  books: Books,
  env: Record<string, string | undefined> = process.env,
): CostCentreReport {
  const asOf = books.synced_at.slice(0, 10);
  const fyStart = fyStartFor(asOf);
  const hasData = hasCostCentres(books);

  const main = buildReport(books, undefined, env);
  const customerNames = new Set(main.customers.map((c) => c.name));
  const supplierNames = new Set(main.suppliers.map((p) => p.name));

  const map = new Map<string, { revenue: number; cost: number; vouchers: Set<string> }>();
  const ensure = (name: string) => {
    let rec = map.get(name);
    if (!rec) {
      rec = { revenue: 0, cost: 0, vouchers: new Set() };
      map.set(name, rec);
    }
    return rec;
  };

  const duties = new Set(books.ledgers.filter((l) => isDutyLedger(l)).map((l) => l.name));
  const unallocated = { revenue: 0, cost: 0 };

  for (const v of books.vouchers) {
    if (v.date < fyStart || v.date > asOf) continue;
    const base = v.base_type.toLowerCase();
    if (!["sales", "purchase", "journal", "credit note", "debit note"].includes(base)) continue;

    const partyLines = v.entries.filter((e) => customerNames.has(e.ledger) || supplierNames.has(e.ledger));
    const customer = partyLines.filter((e) => customerNames.has(e.ledger)).reduce((sum, e) => sum - e.amount, 0);
    const supplier = partyLines.filter((e) => supplierNames.has(e.ledger)).reduce((sum, e) => sum + e.amount, 0);

    // The same entries the rest of the dashboard counts as billed. A journal on a customer, or one
    // that lowers what a supplier is owed, is a correction or TDS.
    let side: "revenue" | "cost" | null = null;
    if (base === "sales") side = Math.abs(customer) > 0.5 ? "revenue" : null;
    else if (base === "purchase") side = Math.abs(supplier) > 0.5 ? "cost" : null;
    else if (base === "journal") side = supplier > 0.5 ? "cost" : null;
    else if (base === "credit note") side = customer < -0.5 ? "revenue" : supplier > 0.5 ? "cost" : null;
    else side = customer > 0.5 ? "revenue" : supplier < -0.5 ? "cost" : null;
    if (!side) continue;

    const lines = v.entries.filter((e) => !partyLines.includes(e) && !duties.has(e.ledger));
    const sign = side === "revenue" ? 1 : -1;
    const value = sign * lines.reduce((sum, e) => sum + e.amount, 0);
    // Tally puts cost centres on the income or expense line, and on the party line only if set up that way.
    const own = collectAllocations(lines);
    const allocations = own.length > 0 ? own : collectAllocations(partyLines);
    let allocated = 0;
    for (const a of allocations) {
      const share = Math.abs(a.amount) * (value < 0 ? -1 : 1);
      const rec = ensure(a.name);
      rec[side] += share;
      rec.vouchers.add(v.guid || `${v.date}-${v.number}`);
      allocated += share;
    }
    if (Math.abs(value - allocated) > 0.5) unallocated[side] += value - allocated;
  }

  const rows: CostCentreRow[] = [...map.entries()]
    .map(([name, rec]) => {
      const profit = rec.revenue - rec.cost;
      return {
        name,
        revenue: rec.revenue,
        cost: rec.cost,
        profit,
        marginPct: margin(rec.revenue, profit),
        voucherCount: rec.vouchers.size,
      };
    })
    .sort((a, b) => b.profit - a.profit || b.revenue - a.revenue || a.name.localeCompare(b.name));

  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0) + unallocated.revenue;
  const totalCost = rows.reduce((s, r) => s + r.cost, 0) + unallocated.cost;
  const totalProfit = totalRevenue - totalCost;

  return {
    company: books.company,
    asOf,
    fyStart,
    fyLabel: fyLabel(fyStart),
    words: main.words,
    hasData,
    rows,
    unallocated: {
      ...unallocated,
      profit: unallocated.revenue - unallocated.cost,
    },
    totals: {
      revenue: totalRevenue,
      cost: totalCost,
      profit: totalProfit,
      marginPct: margin(totalRevenue, totalProfit),
    },
  };
}
