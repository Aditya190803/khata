import { config, voucherKinds } from "./config";
import type { Bill, Books, Ledger, Voucher } from "./types";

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

function kindOf(ledger: Ledger | undefined): PartyKind | null {
  if (!ledger) return null;
  if (config.clientGroups.includes(ledger.group)) return "client";
  if (config.influencerGroups.includes(ledger.group)) return "influencer";
  return null;
}

const amt = (v: Voucher) => Math.abs(v.amount);

/** Does this voucher raise what the party owes / is owed (true), or settle it (false)? */
function classify(v: Voucher, kind: PartyKind): "billed" | "settled" | "adjusted" | null {
  if (kind === "client") {
    if (voucherKinds.invoice.test(v.type)) return "billed";
    if (voucherKinds.receipt.test(v.type)) return "settled";
    if (voucherKinds.creditNote.test(v.type)) return "adjusted";
    return null;
  }
  if (voucherKinds.payment.test(v.type)) return "settled";
  if (voucherKinds.debitNote.test(v.type)) return "adjusted";
  if (voucherKinds.bill.test(v.type)) return "billed";
  return null;
}

/** Outstanding from Tally's sign convention: clients owe a debit, influencers are owed a credit. */
function outstandingOf(ledger: Ledger, kind: PartyKind) {
  return kind === "client" ? -ledger.closing_balance : ledger.closing_balance;
}

/**
 * When the sync doesn't send Tally's bill-wise outstanding, match settlements to
 * the oldest bills first. Close to what Tally shows when bills are linked properly.
 */
function deriveBills(vouchers: Voucher[], party: string, kind: PartyKind): Bill[] {
  const credit = kind === "client" ? config.defaultClientCreditDays : config.defaultInfluencerCreditDays;
  const open: Bill[] = [];
  let pool = 0;
  const sorted = vouchers.filter((v) => v.party === party && v.date).sort((a, b) => a.date!.localeCompare(b.date!));
  for (const v of sorted) {
    const c = classify(v, kind);
    if (c === "billed") {
      open.push({
        kind: kind === "client" ? "receivable" : "payable",
        party,
        ref: v.number,
        date: v.date,
        due_date: addDays(v.date!, credit),
        pending: amt(v),
      });
    } else if (c === "settled" || c === "adjusted") {
      pool += amt(v);
    }
    while (pool > 0 && open.length) {
      const take = Math.min(pool, open[0].pending);
      open[0].pending -= take;
      pool -= take;
      if (open[0].pending <= 0.5) open.shift();
    }
  }
  return open;
}

export type Report = ReturnType<typeof buildReport>;

export function buildReport(books: Books) {
  const asOf = books.syncedAt.slice(0, 10);
  const fyStart = fyStartFor(asOf);
  const monthStart = `${asOf.slice(0, 7)}-01`;

  const ledgerByName = new Map(books.ledgers.map((l) => [l.name, l]));
  const parties = books.ledgers
    .map((l) => ({ ledger: l, kind: kindOf(l) }))
    .filter((p): p is { ledger: Ledger; kind: PartyKind } => p.kind !== null);

  // Open bills: Tally's own when present, otherwise worked out.
  const billsByParty = new Map<string, Bill[]>();
  for (const { ledger, kind } of parties) {
    const wanted = kind === "client" ? "receivable" : "payable";
    const bills = books.bills
      ? books.bills.filter((b) => b.party === ledger.name && b.kind === wanted && Math.abs(b.pending) > 0.5)
      : deriveBills(books.vouchers, ledger.name, kind);
    billsByParty.set(
      ledger.name,
      bills.map((b) => ({ ...b, pending: Math.abs(b.pending) })),
    );
  }

  const overdueDays = (b: Bill) => (b.due_date ? Math.max(0, daysBetween(b.due_date, asOf)) : 0);

  const rows: PartyRow[] = parties.map(({ ledger, kind }) => {
    const mine = books.vouchers.filter((v) => v.party === ledger.name && v.date);
    let billedFY = 0;
    let settledFY = 0;
    let lastSettled: string | null = null;
    for (const v of mine) {
      const c = classify(v, kind);
      if (c === "settled" && (!lastSettled || v.date! > lastSettled)) lastSettled = v.date;
      if (v.date! < fyStart || v.date! > asOf) continue;
      if (c === "billed") billedFY += amt(v);
      if (c === "settled") settledFY += amt(v);
    }
    const bills = billsByParty.get(ledger.name) ?? [];
    const overdueBills = bills.filter((b) => overdueDays(b) > 0);
    const upcoming = bills
      .filter((b) => b.due_date && overdueDays(b) === 0)
      .map((b) => b.due_date!)
      .sort();
    const outstanding = outstandingOf(ledger, kind);
    const billTotal = bills.reduce((s, b) => s + b.pending, 0);
    return {
      name: ledger.name,
      kind,
      billedFY,
      settledFY,
      outstanding,
      overdue: overdueBills.reduce((s, b) => s + b.pending, 0),
      oldestOverdueDays: overdueBills.reduce((m, b) => Math.max(m, overdueDays(b)), 0),
      nextDue: upcoming[0] ?? null,
      lastSettled,
      openBills: bills.length,
      unmatched: Math.abs(outstanding - billTotal) > 1 ? outstanding - billTotal : 0,
    };
  });

  const clients = rows.filter((r) => r.kind === "client").sort((a, b) => b.outstanding - a.outstanding);
  const influencers = rows.filter((r) => r.kind === "influencer").sort((a, b) => b.outstanding - a.outstanding);
  const sum = (list: PartyRow[], key: keyof PartyRow) => list.reduce((s, r) => s + (r[key] as number), 0);

  // Month by month, across the financial year so far.
  const months: MonthPoint[] = [];
  for (let d = fyStart; d <= asOf; ) {
    months.push({ key: d.slice(0, 7), received: 0, paid: 0, invoiced: 0 });
    const [y, m] = d.split("-").map(Number);
    d = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  const monthIndex = new Map(months.map((m, i) => [m.key, i]));
  const kindByName = new Map(parties.map((p) => [p.ledger.name, p.kind]));
  let receivedThisMonth = 0;
  let paidThisMonth = 0;
  const activity: ActivityItem[] = [];
  for (const v of books.vouchers) {
    const kind = kindByName.get(v.party);
    if (!kind || !v.date || v.date > asOf) continue;
    const c = classify(v, kind);
    const i = monthIndex.get(v.date.slice(0, 7));
    if (i !== undefined && v.date >= fyStart) {
      if (kind === "client" && c === "settled") months[i].received += amt(v);
      if (kind === "client" && c === "billed") months[i].invoiced += amt(v);
      if (kind === "influencer" && c === "settled") months[i].paid += amt(v);
    }
    if (c === "settled") {
      if (v.date >= monthStart) kind === "client" ? (receivedThisMonth += amt(v)) : (paidThisMonth += amt(v));
      activity.push({
        date: v.date,
        party: v.party,
        kind,
        direction: kind === "client" ? "in" : "out",
        amount: amt(v),
        number: v.number,
        narration: v.narration ?? "",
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

  const bank = books.ledgers
    .filter((l) => config.bankGroups.includes(l.group))
    .reduce((s, l) => s - l.closing_balance, 0);

  return {
    company: books.company,
    syncedAt: books.syncedAt,
    isSample: books.isSample,
    asOf,
    fyStart,
    fyLabel: fyLabel(fyStart),
    totals: {
      receivedFY: sum(clients, "settledFY"),
      invoicedFY: sum(clients, "billedFY"),
      receivedThisMonth,
      toReceive: sum(clients, "outstanding"),
      overdueReceive: sum(clients, "overdue"),
      toPay: sum(influencers, "outstanding"),
      overduePay: sum(influencers, "overdue"),
      dueThisWeekPay: schedule[1].amount,
      paidInfluencersFY: sum(influencers, "settledFY"),
      influencerBilledFY: sum(influencers, "billedFY"),
      paidThisMonth,
      bank,
      hasBank: books.ledgers.some((l) => config.bankGroups.includes(l.group)),
    },
    months,
    ageing,
    schedule,
    clients,
    influencers,
    openReceivables,
    openPayables,
    activity: activity.slice(0, 12),
    billsFromTally: books.bills !== null,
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

  const mine = books.vouchers
    .filter((v) => v.party === name && v.date && v.date <= report.asOf)
    .sort((a, b) => a.date!.localeCompare(b.date!));

  // Work back from today's balance so the statement ends on the ledger's figure.
  const movement = (v: Voucher) => {
    const c = classify(v, row.kind);
    return c === "billed" ? amt(v) : c === "settled" || c === "adjusted" ? -amt(v) : 0;
  };
  let balance = row.outstanding - mine.reduce((s, v) => s + movement(v), 0);
  const opening = balance;
  const lines: StatementLine[] = mine.map((v) => {
    const m = movement(v);
    balance += m;
    return {
      date: v.date!,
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
