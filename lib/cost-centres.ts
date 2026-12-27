import { buildReport, fyLabel, fyStartFor } from "./analytics.ts";
import type { Books, CostAllocation, Voucher, VoucherEntry } from "./types.ts";
import type { Words } from "./words.ts";

// Profit per cost centre (campaign) based on optional Tally cost centre allocations.
// Amounts on billing/cost vouchers without a cost centre are shown openly as unallocated.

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

/**
 * Attribute a voucher's revenue or cost across its Tally cost centres.
 * Looks first at allocations on non-party income/expense lines (Tally's standard
 * placement), then falls back to allocations on the party lines themselves.
 */
function pickAllocations(voucher: Voucher, partyNames: Set<string>): CostAllocation[] {
  const nonParty = voucher.entries.filter((e) => !partyNames.has(e.ledger));
  const fromCounter = collectAllocations(nonParty);
  if (fromCounter.length > 0) return fromCounter;
  const partyLines = voucher.entries.filter((e) => partyNames.has(e.ledger));
  return collectAllocations(partyLines);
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

  let unallocatedRevenue = 0;
  let unallocatedCost = 0;

  for (const v of books.vouchers) {
    if (v.date < fyStart || v.date > asOf) continue;
    const base = v.base_type.toLowerCase();
    const vid = v.guid || `${v.date}-${v.number}`;

    // Receivable billing: Sales, Credit Note returns, or Debit Note additions.
    if (base === "sales" || base === "credit note" || base === "debit note") {
      const billed = v.entries
        .filter((e) => {
          if (!customerNames.has(e.ledger)) return false;
          const m = -e.amount;
          if (base === "sales") return true;
          if (base === "credit note") return m < 0;
          return m > 0;
        })
        .reduce((s, e) => s + -e.amount, 0);
      if (Math.abs(billed) > 0.5) {
        const allocs = pickAllocations(v, customerNames);
        if (allocs.length === 0) {
          unallocatedRevenue += billed;
        } else {
          let allocated = 0;
          for (const a of allocs) {
            const share = Math.abs(a.amount) * (billed < 0 ? -1 : 1);
            const rec = ensure(a.name);
            rec.revenue += share;
            rec.vouchers.add(vid);
            allocated += share;
          }
          const diff = billed - allocated;
          if (Math.abs(diff) > 0.5) unallocatedRevenue += diff;
        }
      }
    }

    // Payable cost: Purchase, Debit Note returns, Credit Note additions, or Journal bills.
    if (base === "purchase" || base === "journal" || base === "debit note" || base === "credit note") {
      const cost = v.entries
        .filter((e) => {
          if (!supplierNames.has(e.ledger)) return false;
          if (base === "purchase") return true;
          if (base === "debit note") return e.amount < 0;
          return e.amount > 0;
        })
        .reduce((s, e) => s + e.amount, 0);
      if (Math.abs(cost) > 0.5) {
        const allocs = pickAllocations(v, supplierNames);
        if (allocs.length === 0) {
          unallocatedCost += cost;
        } else {
          let allocated = 0;
          for (const a of allocs) {
            const share = Math.abs(a.amount) * (cost < 0 ? -1 : 1);
            const rec = ensure(a.name);
            rec.cost += share;
            rec.vouchers.add(vid);
            allocated += share;
          }
          const diff = cost - allocated;
          if (Math.abs(diff) > 0.5) unallocatedCost += diff;
        }
      }
    }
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

  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0) + unallocatedRevenue;
  const totalCost = rows.reduce((s, r) => s + r.cost, 0) + unallocatedCost;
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
      revenue: unallocatedRevenue,
      cost: unallocatedCost,
      profit: unallocatedRevenue - unallocatedCost,
    },
    totals: {
      revenue: totalRevenue,
      cost: totalCost,
      profit: totalProfit,
      marginPct: margin(totalRevenue, totalProfit),
    },
  };
}
