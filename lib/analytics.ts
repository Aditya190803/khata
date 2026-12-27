import { resolveBookConfig, type ResolvedBookConfig } from "./config.ts";
import { percentChange, resolvePeriod, shiftYears, type PeriodSelection } from "./period.ts";
import type { Bill, Books, Ledger, Voucher } from "./types.ts";
import { resolveWords } from "./words.ts";

export type PartyKind = "customer" | "supplier";

export type PartyRow = {
  name: string;
  kind: PartyKind;
  /** Invoiced to the customer, or billed by the supplier, this financial year. */
  billedFY: number;
  /** Received from the customer, or paid to the supplier, this financial year. */
  settledFY: number;
  /** What is still open, from the ledger's closing balance. */
  outstanding: number;
  overdue: number;
  oldestOverdueDays: number;
  nextDue: string | null;
  lastSettled: string | null;
  openBills: number;
  /** Tally has no bill-wise details for this party, so its open bills are worked out. */
  billsEstimated: boolean;
  /** Part of the balance not linked to any bill in Tally (payments "on account"). */
  unmatched: number;
};

/** What falls due in one stretch of time, in both directions. */
export type DueSlot = {
  key: string;
  label: string;
  late: boolean;
  receive: number;
  receiveCount: number;
  pay: number;
  payCount: number;
};

export type MonthPoint = { key: string; received: number; paid: number; invoiced: number };

export type PeriodTotals = {
  invoiced: number;
  received: number;
  paid: number;
  billedOut: number;
};

export type PeriodComparison = PeriodTotals & {
  from: string;
  to: string;
  invoicedChangePct: number | null;
  receivedChangePct: number | null;
  paidChangePct: number | null;
};

export type ActivityItem = {
  date: string;
  party: string;
  kind: PartyKind;
  direction: "in" | "out";
  amount: number;
  number: string;
  narration: string;
};

const DAY = 86400000;
const toTime = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const daysBetween = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / DAY);
const addDays = (d: string, n: number) => new Date(toTime(d) + n * DAY).toISOString().slice(0, 10);

export function fyStartFor(asOf: string): string {
  const [y, m] = asOf.split("-").map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

export function fyLabel(fyStart: string): string {
  const y = Number(fyStart.slice(0, 4));
  return `FY ${y}-${String(y + 1).slice(2)}`;
}

const hasGroup = (groups: string[], name: string) => groups.some((g) => g.toLowerCase() === name.toLowerCase());

/**
 * Determine whether a ledger is a customer (receivable) or supplier (payable).
 * The nearest matching group wins so subgroups follow their parent.
 * If a group belongs to both customerGroups and supplierGroups, decide by closing
 * balance (debit = customer, credit = supplier), falling back to voucher mix at zero.
 */
function kindOf(
  ledger: Ledger,
  cfg: ResolvedBookConfig,
  salesTotal: Map<string, number>,
  purchaseTotal: Map<string, number>,
): PartyKind | null {
  for (const group of ledger.groups) {
    const isSup = hasGroup(cfg.supplierGroups, group);
    const isCust = hasGroup(cfg.customerGroups, group);
    if (isSup && !isCust) return "supplier";
    if (isCust && !isSup) return "customer";
    if (isSup && isCust) {
      if (ledger.closing_balance < -0.5) return "customer";
      if (ledger.closing_balance > 0.5) return "supplier";
      return (purchaseTotal.get(ledger.name) ?? 0) > (salesTotal.get(ledger.name) ?? 0) ? "supplier" : "customer";
    }
  }
  return null;
}

type Category = "billed" | "settled" | "adjusted";

/** One party's share of one voucher. */
type Posting = {
  voucher: Voucher;
  date: string;
  category: Category;
  /** Positive raises what is outstanding, negative reduces it. */
  movement: number;
};

function categorise(v: Voucher, kind: PartyKind, movement: number): Category {
  const type = v.base_type.toLowerCase();
  if (type === "receipt" || type === "payment" || type === "contra") return "settled";
  if (kind === "customer") {
    if (type === "sales") return "billed";
    // Credit note to a customer (sales return) reduces net invoiced; debit note raises it.
    if (type === "credit note" && movement < 0) return "billed";
    if (type === "debit note" && movement > 0) return "billed";
    return "adjusted";
  }
  // Supplier side: purchases, purchase returns (debit notes), extra charges (credit notes),
  // and supplier bills booked via journal (positive movement). A negative journal is TDS or a correction.
  if (type === "purchase") return "billed";
  if (type === "debit note" && movement < 0) return "billed";
  if (type === "credit note" && movement > 0) return "billed";
  if (type === "journal" && movement > 0) return "billed";
  return "adjusted";
}

/** Customers owe a debit (negative in Tally), suppliers are owed a credit. */
const owed = (amount: number, kind: PartyKind) => (kind === "customer" ? -amount : amount);

function postingsByParty(books: Books, kinds: Map<string, PartyKind>, asOf: string): Map<string, Posting[]> {
  const out = new Map<string, Posting[]>([...kinds.keys()].map((name) => [name, []]));
  for (const v of books.vouchers) {
    if (v.date > asOf) continue;
    for (const e of v.entries) {
      const kind = kinds.get(e.ledger);
      if (!kind || !e.amount) continue;
      const movement = owed(e.amount, kind);
      out.get(e.ledger)!.push({ voucher: v, date: v.date, category: categorise(v, kind, movement), movement });
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/**
 * When Tally has no bill-wise details for a party, match settlements to the oldest
 * bills first. Whatever was open at the start of the period is the oldest of all.
 */
function deriveBills(
  postings: Posting[],
  party: string,
  kind: PartyKind,
  opening: number,
  periodFrom: string,
  cfg: ResolvedBookConfig,
): Bill[] {
  const credit = kind === "customer" ? cfg.defaultCustomerCreditDays : cfg.defaultSupplierCreditDays;
  const billKind = kind === "customer" ? "receivable" : "payable";
  const open: Bill[] = [];
  let pool = Math.max(0, -opening);
  if (opening > 0) {
    open.push({ kind: billKind, party, ref: "Opening balance", date: periodFrom, due_date: periodFrom, pending: opening });
  }
  for (const p of postings) {
    if (p.movement < 0) {
      pool -= p.movement;
    } else {
      open.push({
        kind: billKind,
        party,
        ref: p.voucher.number,
        date: p.date,
        due_date: addDays(p.date, credit),
        pending: p.movement,
      });
    }
  }
  return open.filter((b) => {
    const take = Math.min(pool, b.pending);
    b.pending -= take;
    pool -= take;
    return b.pending > 0.5;
  });
}

const sumMovement = (postings: Posting[]) => postings.reduce((s, p) => s + p.movement, 0);

function combineUniqueVouchers(primary: Voucher[], secondary?: Voucher[]): Voucher[] {
  if (!secondary || secondary.length === 0) return primary;
  const seen = new Set<string>();
  const out: Voucher[] = [];
  for (const v of primary) {
    if (v.guid) seen.add(v.guid);
    out.push(v);
  }
  for (const v of secondary) {
    if (v.guid && seen.has(v.guid)) continue;
    out.push(v);
  }
  return out;
}

function monthBuckets(from: string, to: string): MonthPoint[] {
  const out: MonthPoint[] = [];
  if (from > to) return out;
  let d = `${from.slice(0, 7)}-01`;
  const endMonth = `${to.slice(0, 7)}-01`;
  while (d <= endMonth) {
    out.push({ key: d.slice(0, 7), received: 0, paid: 0, invoiced: 0 });
    const [y, m] = d.split("-").map(Number);
    d = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  return out;
}

function summarizeRange(
  vouchers: Voucher[],
  kinds: Map<string, PartyKind>,
  from: string,
  to: string,
): { totals: PeriodTotals; months: MonthPoint[]; hasAnyVoucher: boolean } {
  const months = monthBuckets(from, to);
  const monthIndex = new Map(months.map((m, i) => [m.key, i]));
  const totals: PeriodTotals = { invoiced: 0, received: 0, paid: 0, billedOut: 0 };
  let hasAnyVoucher = false;

  for (const v of vouchers) {
    if (v.date < from || v.date > to) continue;
    hasAnyVoucher = true;
    const mi = monthIndex.get(v.date.slice(0, 7));
    for (const e of v.entries) {
      const kind = kinds.get(e.ledger);
      if (!kind || !e.amount) continue;
      const movement = owed(e.amount, kind);
      const cat = categorise(v, kind, movement);
      if (kind === "customer") {
        if (cat === "billed") {
          totals.invoiced += movement;
          if (mi !== undefined) months[mi].invoiced += movement;
        } else if (cat === "settled") {
          totals.received -= movement;
          if (mi !== undefined) months[mi].received -= movement;
        }
      } else {
        if (cat === "billed") {
          totals.billedOut += movement;
        } else if (cat === "settled") {
          totals.paid -= movement;
          if (mi !== undefined) months[mi].paid -= movement;
        }
      }
    }
  }
  return { totals, months, hasAnyVoucher };
}

export type Report = ReturnType<typeof buildReport>;

export function buildReport(
  books: Books,
  selectedPeriod?: PeriodSelection,
  env: Record<string, string | undefined> = process.env,
) {
  const cfg = resolveBookConfig(books, env);
  const words = resolveWords(books, env);
  const asOf = books.synced_at.slice(0, 10);
  const fyStart = fyStartFor(asOf);
  const monthStart = `${asOf.slice(0, 7)}-01`;
  const period = selectedPeriod ?? resolvePeriod(undefined, asOf, fyStart);

  const salesTotal = new Map<string, number>();
  const purchaseTotal = new Map<string, number>();
  for (const v of books.vouchers) {
    if (v.date > asOf) continue;
    const t = v.base_type.toLowerCase();
    if (t === "sales") {
      for (const e of v.entries) salesTotal.set(e.ledger, (salesTotal.get(e.ledger) ?? 0) + Math.abs(e.amount));
    } else if (t === "purchase") {
      for (const e of v.entries) purchaseTotal.set(e.ledger, (purchaseTotal.get(e.ledger) ?? 0) + Math.abs(e.amount));
    }
  }

  const parties = books.ledgers
    .map((l) => ({ ledger: l, kind: kindOf(l, cfg, salesTotal, purchaseTotal) }))
    .filter((p): p is { ledger: Ledger; kind: PartyKind } => p.kind !== null);

  const kinds = new Map(parties.map((p) => [p.ledger.name, p.kind]));
  const postings = postingsByParty(books, kinds, asOf);

  // Open bills: Tally's own when present, otherwise worked out.
  const billsByParty = new Map<string, Bill[]>();
  const estimated = new Set<string>();
  for (const { ledger, kind } of parties) {
    const wanted = kind === "customer" ? "receivable" : "payable";
    const outstanding = owed(ledger.closing_balance, kind);
    // Negative bills are advances. They aren't due from anyone, and show up as "not linked".
    let bills = (books.bills ?? []).filter((b) => b.party === ledger.name && b.kind === wanted && b.pending > 0.5);
    if (bills.length === 0 && outstanding > 1) {
      const mine = postings.get(ledger.name)!;
      bills = deriveBills(mine, ledger.name, kind, outstanding - sumMovement(mine), books.period.from, cfg);
      estimated.add(ledger.name);
    }
    billsByParty.set(ledger.name, bills);
  }

  const overdueDays = (b: Bill) => (b.due_date ? Math.max(0, daysBetween(b.due_date, asOf)) : 0);

  const rows: PartyRow[] = parties.map(({ ledger, kind }) => {
    let billedFY = 0;
    let settledFY = 0;
    let lastSettled: string | null = null;
    for (const p of postings.get(ledger.name)!) {
      if (p.category === "settled" && p.movement < 0) lastSettled = p.date;
      if (p.date < fyStart) continue;
      if (p.category === "billed") billedFY += p.movement;
      if (p.category === "settled") settledFY -= p.movement;
    }
    const bills = billsByParty.get(ledger.name) ?? [];
    const overdueBills = bills.filter((b) => overdueDays(b) > 0);
    const upcoming = bills
      .filter((b) => b.due_date && overdueDays(b) === 0)
      .map((b) => b.due_date!)
      .sort();
    const outstanding = owed(ledger.closing_balance, kind);
    const billTotal = bills.reduce((s, b) => s + b.pending, 0);
    return {
      name: ledger.name,
      kind,
      billedFY,
      settledFY,
      outstanding,
      // Money already in hand but not linked to a bill can't still be late.
      overdue: Math.min(Math.max(0, outstanding), overdueBills.reduce((s, b) => s + b.pending, 0)),
      oldestOverdueDays: overdueBills.reduce((m, b) => Math.max(m, overdueDays(b)), 0),
      nextDue: upcoming[0] ?? null,
      lastSettled,
      openBills: bills.length,
      billsEstimated: estimated.has(ledger.name),
      unmatched: Math.abs(outstanding - billTotal) > 1 ? outstanding - billTotal : 0,
    };
  });

  const customers = rows.filter((r) => r.kind === "customer").sort((a, b) => b.outstanding - a.outstanding);
  const suppliers = rows.filter((r) => r.kind === "supplier").sort((a, b) => b.outstanding - a.outstanding);
  const sum = (list: PartyRow[], key: keyof PartyRow) => list.reduce((s, r) => s + (r[key] as number), 0);

  // One party's advance doesn't reduce what another owes, so the two are kept apart.
  const owing = (list: PartyRow[]) => list.reduce((s, r) => s + Math.max(0, r.outstanding), 0);
  const advance = (list: PartyRow[]) => list.reduce((s, r) => s + Math.max(0, -r.outstanding), 0);

  // Month by month, across the financial year so far.
  const months: MonthPoint[] = [];
  for (let d = fyStart; d <= asOf; ) {
    months.push({ key: d.slice(0, 7), received: 0, paid: 0, invoiced: 0 });
    const [y, m] = d.split("-").map(Number);
    d = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  const monthIndex = new Map(months.map((m, i) => [m.key, i]));
  let receivedThisMonth = 0;
  let paidThisMonth = 0;
  const activity: ActivityItem[] = [];
  for (const { ledger, kind } of parties) {
    for (const p of postings.get(ledger.name)!) {
      const i = monthIndex.get(p.date.slice(0, 7));
      if (i !== undefined) {
        if (kind === "customer" && p.category === "settled") months[i].received -= p.movement;
        if (kind === "customer" && p.category === "billed") months[i].invoiced += p.movement;
        if (kind === "supplier" && p.category === "settled") months[i].paid -= p.movement;
      }
      if (p.category !== "settled") continue;
      if (p.date >= monthStart) {
        if (kind === "customer") receivedThisMonth -= p.movement;
        else paidThisMonth -= p.movement;
      }
      activity.push({
        date: p.date,
        party: ledger.name,
        kind,
        // A refund runs the other way.
        direction: (kind === "customer") === p.movement < 0 ? "in" : "out",
        amount: Math.abs(p.movement),
        number: p.voucher.number,
        narration: p.voucher.narration ?? "",
      });
    }
  }
  activity.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);

  // Every open bill on one time line, from longest late to furthest away.
  const slot = (key: string, label: string, late: boolean): DueSlot => ({
    key, label, late, receive: 0, receiveCount: 0, pay: 0, payCount: 0,
  });
  const timeline = [
    slot("late-60+", "Over 60 days late", true),
    slot("late-60", "31-60 days late", true),
    slot("late-30", "1-30 days late", true),
    slot("week", "Due within 7 days", false),
    slot("month", "Due in 8-30 days", false),
    slot("two-months", "Due in 31-60 days", false),
    slot("later", "Due later", false),
  ];
  const openReceivables: (Bill & { overdueDays: number; dueIn: number | null })[] = [];
  const openPayables: (Bill & { overdueDays: number; dueIn: number | null })[] = [];
  for (const { ledger, kind } of parties) {
    for (const b of billsByParty.get(ledger.name) ?? []) {
      const late = overdueDays(b);
      const dueIn = b.due_date ? daysBetween(asOf, b.due_date) : null;
      const at =
        late > 60 ? 0 : late > 30 ? 1 : late > 0 ? 2 : dueIn === null || dueIn > 60 ? 6 : dueIn <= 7 ? 3 : dueIn <= 30 ? 4 : 5;
      if (kind === "customer") {
        timeline[at].receive += b.pending;
        timeline[at].receiveCount += 1;
        openReceivables.push({ ...b, overdueDays: late, dueIn });
      } else {
        timeline[at].pay += b.pending;
        timeline[at].payCount += 1;
        openPayables.push({ ...b, overdueDays: late, dueIn });
      }
    }
  }
  openPayables.sort((a, b) => (a.due_date ?? "9").localeCompare(b.due_date ?? "9"));
  openReceivables.sort((a, b) => b.overdueDays - a.overdueDays || b.pending - a.pending);

  const bankLedgers = books.ledgers.filter((l) => l.groups.some((g) => hasGroup(cfg.bankGroups, g)));
  const bank = bankLedgers.reduce((s, l) => s - l.closing_balance, 0);

  // Opening balance plus entries must give Tally's closing balance. If not, entries are missing.
  const moved = new Map<string, number>();
  for (const v of books.vouchers) for (const e of v.entries) moved.set(e.ledger, (moved.get(e.ledger) ?? 0) + e.amount);
  const mismatched = [...parties.map((p) => p.ledger), ...bankLedgers]
    .filter((l) => Math.abs(l.opening_balance + (moved.get(l.name) ?? 0) - l.closing_balance) > 1)
    .map((l) => l.name);

  // Selected period totals, monthly series, and optional prior-year comparison.
  // Kept separate from opening/closing balance verification so prior_vouchers never disturbs mismatched.
  const allVouchers = combineUniqueVouchers(books.vouchers, books.prior_vouchers);
  const currentRange = summarizeRange(allVouchers, kinds, period.from, period.to);
  const priorRange = summarizeRange(allVouchers, kinds, period.prevFrom, period.prevTo);
  // Earlier days are unknown, not zero, so a comparison that reaches back past them would mislead.
  const entriesFrom = books.prior_vouchers?.length ? shiftYears(books.period.from, -1) : books.period.from;
  const comparison: PeriodComparison | null = priorRange.hasAnyVoucher && period.prevFrom >= entriesFrom
    ? {
        ...priorRange.totals,
        from: period.prevFrom,
        to: period.prevTo,
        invoicedChangePct: percentChange(currentRange.totals.invoiced, priorRange.totals.invoiced),
        receivedChangePct: percentChange(currentRange.totals.received, priorRange.totals.received),
        paidChangePct: percentChange(currentRange.totals.paid, priorRange.totals.paid),
      }
    : null;

  return {
    company: books.company,
    syncedAt: books.synced_at,
    isSample: books.isSample,
    asOf,
    fyStart,
    fyLabel: fyLabel(fyStart),
    words,
    period,
    periodTotals: currentRange.totals,
    periodMonths: currentRange.months,
    comparison,
    /** The first day the synced entries cover. */
    entriesFrom,
    totals: {
      receivedFY: sum(customers, "settledFY"),
      invoicedFY: sum(customers, "billedFY"),
      receivedThisMonth,
      toReceive: owing(customers),
      advancesFromCustomers: advance(customers),
      overdueReceive: sum(customers, "overdue"),
      toPay: owing(suppliers),
      advancesToSuppliers: advance(suppliers),
      overduePay: sum(suppliers, "overdue"),
      dueThisWeekPay: timeline[3].pay,
      paidSuppliersFY: sum(suppliers, "settledFY"),
      supplierBilledFY: sum(suppliers, "billedFY"),
      paidThisMonth,
      bank,
      hasBank: bankLedgers.length > 0,
    },
    months,
    timeline,
    customers,
    suppliers,
    openReceivables,
    openPayables,
    activity: activity.slice(0, 12),
    estimatedParties: estimated.size,
    mismatched,
    postings,
  };
}

export type StatementLine = {
  date: string;
  type: string;
  number: string;
  narration: string;
  raises: number;
  settles: number;
  balance: number;
};

export function partyDetail(
  books: Books,
  name: string,
  env: Record<string, string | undefined> = process.env,
) {
  const report = buildReport(books, undefined, env);
  const row = [...report.customers, ...report.suppliers].find((r) => r.name === name);
  if (!row) return null;

  const bills = (row.kind === "customer" ? report.openReceivables : report.openPayables)
    .filter((b) => b.party === name)
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));

  // Work back from today's balance so the statement ends on the ledger's figure.
  const mine = report.postings.get(name)!;
  const opening = row.outstanding - sumMovement(mine);
  let balance = opening;
  const lines: StatementLine[] = mine.map(({ voucher: v, date, movement: m }) => {
    balance += m;
    return {
      date,
      type: v.type,
      number: v.number,
      narration: v.narration ?? "",
      raises: m > 0 ? m : 0,
      settles: m < 0 ? -m : 0,
      balance,
    };
  });

  const ledger = books.ledgers.find((l) => l.name === name);
  const contact = {
    phone: ledger?.phone,
    email: ledger?.email,
  };

  return { report, row, bills, lines: lines.reverse(), opening, contact, words: report.words };
}
