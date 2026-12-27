// Builds data/sample.json: a made-up homeware wholesaler's books in the same JSON shape
// that agent/tally_sync.py pushes. Every name and figure here is invented.
//
//   node scripts/make-sample.mjs
//
// Seeded, so it produces the same file every time.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const AS_OF = new Date("2026-12-15T00:00:00Z");
const START = new Date("2025-04-03T00:00:00Z");
/** The year the dashboard shows. Entries before it are sent apart, as the real app does. */
const YEAR_START = "2026-04-01";

// Small seeded PRNG (mulberry32) so the sample is stable between runs.
let seed = 190803;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (a, b) => a + rand() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const round = (n, step = 500) => Math.round(n / step) * step;

const DAY = 86400000;
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const iso = (d) => d.toISOString().slice(0, 10);

// delay: days after the due date the customer usually pays (can be negative).
const customers = [
  { name: "Lakshmi Home Stores", credit: 30, delay: [-6, 8], size: [2.2e5, 6.5e5], cadence: 1.6 },
  { name: "Urban Nest Interiors", credit: 45, delay: [0, 22], size: [4.5e5, 1.25e6], cadence: 1.0 },
  { name: "Sharma Crockery House", credit: 30, delay: [10, 70], size: [1.4e5, 3.8e5], cadence: 1.4, stuck: ["2026-08"], phone: "98000 00001" },
  { name: "Casa Verde Hotels Pvt Ltd", credit: 45, delay: [-4, 12], size: [3.0e5, 9.0e5], cadence: 1.1 },
  { name: "Tiffin Theory Hospitality", credit: 30, delay: [20, 90], size: [0.9e5, 2.4e5], cadence: 1.2, stuck: ["2026-07", "2026-09"], email: "accounts@example.com" },
  { name: "Northern Lights Retail LLP", credit: 60, delay: [-10, 15], size: [5.0e5, 1.6e6], cadence: 0.7 },
  { name: "Haveli Gifts & Decor", credit: 30, delay: [0, 18], size: [1.8e5, 5.2e5], cadence: 1.3 },
  { name: "Meridian Corporate Gifting", credit: 45, delay: [5, 35], size: [3.5e5, 1.1e6], cadence: 0.8 },
];

const suppliers = [
  "Moradabad Brass Works", "Khurja Pottery Co-op", "Channapatna Toys & Craft", "Sivakasi Print & Pack",
  "Jaipur Block Textiles", "Anand Steel Utensils", "Firozabad Glass Udyog", "Kutch Weavers Guild",
  "Coir House Alappuzha", "Pune Cartons Pvt Ltd", "Saharanpur Woodcraft", "Ambika Ceramics",
].map((name) => ({ name, credit: pick([15, 15, 30]), speed: between(0.2, 1) }));

const lines = [
  "Brass serveware", "Stoneware dinner sets", "Cotton table linen", "Glass tumblers", "Steel storage jars",
  "Festive gift boxes", "Wooden trays", "Coir doormats", "Copper bottles", "Ceramic planters",
];
/** Each one is a cost centre in Tally. */
const channels = ["Retail shops", "Hotels and cafes", "Corporate gifting", "Online orders", "Exhibitions"];

const vouchers = [];
const receivableBills = [];
const payableBills = [];
let guidSeq = 1;
let invoiceSeq = { "25-26": 1, "26-27": 1 };
let billSeq = 1;

const fy = (d) => {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
const guid = () => `nlg-${String(guidSeq++).padStart(6, "0")}`;

// Tally's sign: negative = debit, positive = credit. GST and TDS go to their own ledgers.
const contra = { Sales: "Homeware Sales", Purchase: "Stock Purchases", Receipt: "Current Account", Payment: "Current Account" };
const partySign = { Sales: -1, Payment: -1, Receipt: 1, Purchase: 1 };

function voucher(date, type, number, party, amount, narration, { costCentre = null, taxes = [] } = {}) {
  const signed = partySign[type] * Math.round(amount);
  // taxes: [ledger, amount in Tally's sign]
  const other = { ledger: contra[type], amount: -signed - taxes.reduce((s, [, a]) => s + a, 0) };
  if (costCentre) other.cost_centres = [{ name: costCentre, amount: other.amount }];
  vouchers.push({
    guid: guid(),
    date: iso(date),
    type,
    base_type: type,
    number,
    narration,
    entries: [{ ledger: party, amount: signed }, other, ...taxes.map(([ledger, a]) => ({ ledger, amount: a }))],
  });
}

/** Half central and half state GST, at 18% in all. */
const gst = (net, side) => {
  const half = Math.round(net * 0.09);
  const sign = side === "Output" ? 1 : -1;
  return { total: half * 2, taxes: [[`${side} CGST`, sign * half], [`${side} SGST`, sign * half]] };
};

for (const c of customers) {
  let d = addDays(START, int(0, 20));
  while (d < addDays(AS_OF, -2)) {
    const line = pick(lines);
    const net = round(between(...c.size), 1000);
    const tax = gst(net, "Output");
    const gross = net + tax.total;
    const f = fy(d);
    const seqNum = invoiceSeq[f]++;
    const number = `NH/${f}/${String(seqNum).padStart(4, "0")}`;
    const due = addDays(d, c.credit);
    // Every 7th invoice has no cost centre, as happens in real books.
    const costCentre = seqNum % 7 === 0 ? null : c.name.includes("Hotels") || c.name.includes("Hospitality") ? channels[1]
      : c.name.includes("Corporate") ? channels[2] : pick([channels[0], channels[0], channels[3], channels[4]]);
    voucher(d, "Sales", number, c.name, gross, line, { costCentre, taxes: tax.taxes });

    // When does the customer pay? Sometimes in two parts.
    const payDay = addDays(due, int(...c.delay));
    const split = rand() < 0.22 || (c.stuck || []).includes(iso(d).slice(0, 7));
    const parts = split ? [round(gross * between(0.4, 0.6), 1000), null] : [gross];
    if (split) parts[1] = gross - parts[0];
    let paid = 0;
    parts.forEach((part, i) => {
      const when = addDays(payDay, i * int(12, 40));
      const stuck = (c.stuck || []).includes(iso(d).slice(0, 7)) && i === parts.length - 1;
      if (when <= AS_OF && !stuck) {
        paid += part;
        voucher(when, "Receipt", `RCT/${f}/${String(int(100, 999))}`, c.name, part, `Against ${number}, NEFT`);
      }
    });
    if (paid < gross) {
      receivableBills.push({ party: c.name, ref: number, date: iso(d), due_date: iso(due), pending: gross - paid });
    }

    // The goods come from one to three suppliers.
    const crew = [...suppliers].sort(() => rand() - 0.5).slice(0, int(1, 3));
    const pool = net * between(0.5, 0.66);
    crew.forEach((sup) => {
      const cost = round((pool / crew.length) * between(0.8, 1.2), 500);
      const input = gst(cost, "Input");
      const share = cost + input.total;
      const billDate = addDays(d, int(2, 12));
      if (billDate > AS_OF) return;
      const bf = fy(billDate);
      const ref = `PB/${bf}/${String(billSeq++).padStart(4, "0")}`;
      const billDue = addDays(billDate, sup.credit);
      voucher(billDate, "Purchase", ref, sup.name, share, line, { costCentre, taxes: input.taxes });
      let payWhen = addDays(billDue, Math.round((1 - sup.speed) * int(0, 30)) - int(0, 4));
      if (payWhen < billDate) payWhen = addDays(billDate, 3);
      if (payWhen <= AS_OF) {
        voucher(payWhen, "Payment", `PMT/${bf}/${String(int(100, 999))}`, sup.name, share, `Against ${ref}, UPI`);
      } else {
        payableBills.push({ party: sup.name, ref, date: iso(billDate), due_date: iso(billDue), pending: share });
      }
    });

    d = addDays(d, Math.round(int(18, 40) / c.cadence));
  }
}

// Transport is a service, so tax is deducted from each bill and paid to the government a month later.
const FREIGHT = "Deccan Freight Carriers";
const TDS = "TDS on Contractors (194C)";
const months = [];
for (let d = new Date("2025-04-01T00:00:00Z"); d <= AS_OF; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) months.push(d);
const dutyDue = (names, before) =>
  names.map((name) => [
    name,
    vouchers.filter((v) => v.date < iso(before)).flatMap((v) => v.entries).filter((e) => e.ledger === name).reduce((s, e) => s + e.amount, 0),
  ]);
for (const m of months) {
  const day = addDays(m, int(3, 10));
  if (day <= AS_OF) {
    const net = round(between(38000, 85000), 500);
    const tds = Math.round(net * 0.02);
    voucher(day, "Purchase", `DFC/${int(1000, 9999)}`, FREIGHT, net - tds, "Freight for the month", { taxes: [[TDS, tds]] });
    const paid = addDays(day, 20);
    if (paid <= AS_OF) voucher(paid, "Payment", `PMT/${int(100, 999)}`, FREIGHT, net - tds, "Bank transfer");
    else payableBills.push({ party: FREIGHT, ref: "Freight, December", date: iso(day), due_date: iso(addDays(day, 30)), pending: net - tds });
  }
  voucher(m, "Payment", `SAL/${iso(m).slice(0, 7)}`, "Salaries", round(between(7.5e5, 9.5e5), 1000), "Monthly payroll");
}
vouchers.sort((a, b) => a.date.localeCompare(b.date));
// On the 20th, last month's GST (what was charged less what was paid on purchases) and TDS go to the government.
for (const m of months.slice(1)) {
  const day = addDays(m, 19);
  if (day > AS_OF) continue;
  const due = dutyDue(["Output CGST", "Output SGST", "Input CGST", "Input SGST", TDS], m).filter(([, a]) => a);
  const total = due.reduce((s, [, a]) => s + a, 0);
  if (total <= 0) continue;
  vouchers.push({
    guid: guid(), date: iso(day), type: "Payment", base_type: "Payment", number: `TAX/${iso(m).slice(0, 7)}`,
    narration: "GST and TDS for last month",
    entries: [...due.map(([ledger, a]) => ({ ledger, amount: -a })), { ledger: "Current Account", amount: total }],
  });
}

vouchers.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
const asOfIso = iso(AS_OF);
const known = vouchers.filter((v) => v.date <= asOfIso);
const live = known.filter((v) => v.date >= YEAR_START);
const prior = known.filter((v) => v.date < YEAR_START);

const moved = (name, list) => list.flatMap((v) => v.entries).filter((e) => e.ledger === name).reduce((s, e) => s + e.amount, 0);
const ledger = (name, groups, { opening = 0, ...contact } = {}) => {
  const start = opening + moved(name, prior);
  return { name, groups, opening_balance: start, closing_balance: start + moved(name, live), ...contact };
};
const contactOf = ({ phone, email }) => ({ ...(phone && { phone }), ...(email && { email }) });
const duties = ["Duties & Taxes", "Current Liabilities"];
const ledgers = [
  ...customers.map((c) => ledger(c.name, ["Sundry Debtors", "Current Assets"], contactOf(c))),
  ...[...suppliers.map((x) => x.name), FREIGHT].map((name) => ledger(name, ["Sundry Creditors", "Current Liabilities"])),
  ledger("Current Account", ["Bank Accounts", "Current Assets"], { opening: -2400000 }),
  ledger("Homeware Sales", ["Sales Accounts"]),
  ledger("Stock Purchases", ["Purchase Accounts"]),
  ledger("Salaries", ["Indirect Expenses"]),
  ...["Output CGST", "Output SGST", "Input CGST", "Input SGST", TDS].map((name) => ledger(name, duties)),
];

const payload = {
  format: 2,
  company: "Nilgiri Homeware LLP",
  synced_at: "2026-12-15T18:42:00+05:30",
  period: { from: YEAR_START, to: asOfIso },
  ledgers,
  vouchers: live,
  bills: [
    ...receivableBills.map((b) => ({ kind: "receivable", ...b })),
    ...payableBills.map((b) => ({ kind: "payable", ...b })),
  ],
  prior_vouchers: prior,
};

mkdirSync(join(root, "data"), { recursive: true });
writeFileSync(join(root, "data", "sample.json"), JSON.stringify(payload) + "\n");
console.log(
  `Wrote data/sample.json: ${ledgers.length} ledgers, ${live.length} vouchers and ${prior.length} from last year, ${payload.bills.length} open bills`,
);
