import { config } from "./config.ts";
import type { Bill, Books, Ledger, Voucher } from "./types.ts";

export type PartyKind = "client" | "influencer";

export type PartyRow = {
  name: string;
  kind: PartyKind;
  /** Invoiced to the client, or billed by the influencer, this financial year. */
  billedFY: number;
  /** Received from the client, or paid to the influencer, this financial year. */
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

export type Bucket = { key: string; label: string; amount: number; count: number; tone: number };

export type MonthPoint = { key: string; received: number; paid: number; invoiced: number };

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
  return `FY ${y}–${String(y + 1).slice(2)}`;
}

/** The nearest group that means something to us decides, so subgroups follow their parent. */
function kindOf(ledger: Ledger): PartyKind | null {
  for (const group of ledger.groups) {
    if (config.influencerGroups.includes(group)) return "influencer";
    if (config.clientGroups.includes(group)) return "client";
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
  if (kind === "client") return type === "sales" ? "billed" : "adjusted";
  // Influencer bills are often booked as journals. A journal the other way is TDS or a correction.
  if (type === "purchase" || (type === "journal" && movement > 0)) return "billed";
  return "adjusted";
}

/** Clients owe a debit (negative in Tally), influencers are owed a credit. */
const owed = (amount: number, kind: PartyKind) => (kind === "client" ? -amount : amount);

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
function deriveBills(postings: Posting[], party: string, kind: PartyKind, opening: number, periodFrom: string): Bill[] {
  const credit = kind === "client" ? config.defaultClientCreditDays : config.defaultInfluencerCreditDays;
  const billKind = kind === "client" ? "receivable" : "payable";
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

export type Report = ReturnType<typeof buildReport>;

export function buildReport(books: Books) {
  const asOf = books.synced_at.slice(0, 10);
  const fyStart = fyStartFor(asOf);
  const monthStart = `${asOf.slice(0, 7)}-01`;

  const parties = books.ledgers
    .map((l) => ({ ledger: l, kind: kindOf(l) }))
    .filter((p): p is { ledger: Ledger; kind: PartyKind } => p.kind !== null);

  const kinds = new Map(parties.map((p) => [p.ledger.name, p.kind]));
  const postings = postingsByParty(books, kinds, asOf);

  // Open bills: Tally's own when present, otherwise worked out.
  const billsByParty = new Map<string, Bill[]>();
  const estimated = new Set<string>();
  for (const { ledger, kind } of parties) {
    const wanted = kind === "client" ? "receivable" : "payable";
    const outstanding = owed(ledger.closing_balance, kind);
    // Negative bills are advances. They aren't due from anyone, and show up as "not linked".
    let bills = (books.bills ?? []).filter((b) => b.party === ledger.name && b.kind === wanted && b.pending > 0.5);
    if (bills.length === 0 && outstanding > 1) {
      const mine = postings.get(ledger.name)!;
      bills = deriveBills(mine, ledger.name, kind, outstanding - sumMovement(mine), books.period.from);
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

  const clients = rows.filter((r) => r.kind === "client").sort((a, b) => b.outstanding - a.outstanding);
  const influencers = rows.filter((r) => r.kind === "influencer").sort((a, b) => b.outstanding - a.outstanding);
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
        if (kind === "client" && p.category === "settled") months[i].received -= p.movement;
        if (kind === "client" && p.category === "billed") months[i].invoiced += p.movement;
        if (kind === "influencer" && p.category === "settled") months[i].paid -= p.movement;
      }
      if (p.category !== "settled") continue;
      if (p.date >= monthStart) {
        if (kind === "client") receivedThisMonth -= p.movement;
        else paidThisMonth -= p.movement;
      }
      activity.push({
        date: p.date,
        party: ledger.name,
        kind,
        // A refund runs the other way.
        direction: (kind === "client") === p.movement < 0 ? "in" : "out",
        amount: Math.abs(p.movement),
        number: p.voucher.number,
        narration: p.voucher.narration ?? "",
      });
    }
  }
  activity.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);

  // Receivables by how overdue they are.
  const ageing: Bucket[] = [
    { key: "current", label: "Not due yet", amount: 0, count: 0, tone: 0 },
    { key: "1-30", label: "1–30 days late", amount: 0, count: 0, tone: 1 },
    { key: "31-60", label: "31–60 days late", amount: 0, count: 0, tone: 2 },
    { key: "61-90", label: "61–90 days late", amount: 0, count: 0, tone: 3 },
    { key: "90+", label: "Over 90 days late", amount: 0, count: 0, tone: 4 },
  ];
  // Influencer payables by when they fall due.
  const schedule: Bucket[] = [
    { key: "overdue", label: "Overdue", amount: 0, count: 0, tone: 4 },
    { key: "week", label: "Due in 7 days", amount: 0, count: 0, tone: 2 },
    { key: "month", label: "Due in 8–30 days", amount: 0, count: 0, tone: 1 },
    { key: "later", label: "Later", amount: 0, count: 0, tone: 0 },
  ];
  const openReceivables: (Bill & { overdueDays: number; dueIn: number | null })[] = [];
  const openPayables: (Bill & { overdueDays: number; dueIn: number | null })[] = [];
  for (const { ledger, kind } of parties) {
    for (const b of billsByParty.get(ledger.name) ?? []) {
      const late = overdueDays(b);
      const dueIn = b.due_date ? daysBetween(asOf, b.due_date) : null;
      if (kind === "client") {
        const bucket = late === 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4;
        ageing[bucket].amount += b.pending;
        ageing[bucket].count += 1;
        openReceivables.push({ ...b, overdueDays: late, dueIn });
      } else {
        const bucket = late > 0 ? 0 : dueIn === null || dueIn > 30 ? 3 : dueIn <= 7 ? 1 : 2;
        schedule[bucket].amount += b.pending;
        schedule[bucket].count += 1;
        openPayables.push({ ...b, overdueDays: late, dueIn });
      }
    }
  }
  openPayables.sort((a, b) => (a.due_date ?? "9").localeCompare(b.due_date ?? "9"));
  openReceivables.sort((a, b) => b.overdueDays - a.overdueDays || b.pending - a.pending);

  const bankLedgers = books.ledgers.filter((l) => l.groups.some((g) => config.bankGroups.includes(g)));
  const bank = bankLedgers.reduce((s, l) => s - l.closing_balance, 0);

  // Opening balance plus entries must give Tally's closing balance. If not, entries are missing.
  const moved = new Map<string, number>();
  for (const v of books.vouchers) for (const e of v.entries) moved.set(e.ledger, (moved.get(e.ledger) ?? 0) + e.amount);
  const mismatched = [...parties.map((p) => p.ledger), ...bankLedgers]
    .filter((l) => Math.abs(l.opening_balance + (moved.get(l.name) ?? 0) - l.closing_balance) > 1)
    .map((l) => l.name);

  return {
    company: books.company,
    syncedAt: books.synced_at,
    isSample: books.isSample,
    asOf,
    fyStart,
    fyLabel: fyLabel(fyStart),
    totals: {
      receivedFY: sum(clients, "settledFY"),
      invoicedFY: sum(clients, "billedFY"),
      receivedThisMonth,
      toReceive: owing(clients),
      advancesFromClients: advance(clients),
      overdueReceive: sum(clients, "overdue"),
      toPay: owing(influencers),
      advancesToInfluencers: advance(influencers),
      overduePay: sum(influencers, "overdue"),
      dueThisWeekPay: schedule[1].amount,
      paidInfluencersFY: sum(influencers, "settledFY"),
      influencerBilledFY: sum(influencers, "billedFY"),
      paidThisMonth,
      bank,
      hasBank: bankLedgers.length > 0,
    },
    months,
    ageing,
    schedule,
    clients,
    influencers,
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

export function partyDetail(books: Books, name: string) {
  const report = buildReport(books);
  const row = [...report.clients, ...report.influencers].find((r) => r.name === name);
  if (!row) return null;

  const bills = (row.kind === "client" ? report.openReceivables : report.openPayables)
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

  return { report, row, bills, lines: lines.reverse(), opening };
}
