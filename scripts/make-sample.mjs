// Builds data/sample.json: a made-up ad agency's books in the same JSON shape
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
const START = new Date("2026-01-05T00:00:00Z");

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

// payDelay: days after the due date the brand usually pays (can be negative).
const clients = [
  { name: "Kesar Naturals Pvt Ltd", credit: 30, delay: [-6, 8], size: [2.2e5, 6.5e5], cadence: 1.6 },
  { name: "Bluefin Fintech Pvt Ltd", credit: 45, delay: [0, 22], size: [4.5e5, 1.25e6], cadence: 1.0 },
  { name: "Doodh Daily Foods LLP", credit: 30, delay: [10, 70], size: [1.4e5, 3.8e5], cadence: 1.4, stuck: ["2026-08"] },
  { name: "Monsoon Footwear Co", credit: 45, delay: [-4, 12], size: [3.0e5, 9.0e5], cadence: 1.1 },
  { name: "Tiffin Theory Hospitality", credit: 30, delay: [20, 90], size: [0.9e5, 2.4e5], cadence: 1.2, stuck: ["2026-07", "2026-09"] },
  { name: "Pixelpine Games Studio", credit: 60, delay: [-10, 15], size: [5.0e5, 1.6e6], cadence: 0.7 },
  { name: "Haldi House Skincare", credit: 30, delay: [0, 18], size: [1.8e5, 5.2e5], cadence: 1.3 },
  { name: "UrbanRide EV Mobility", credit: 45, delay: [5, 35], size: [3.5e5, 1.1e6], cadence: 0.8 },
];

const influencers = [
  "Meera Wanders", "Kabir Codes", "The Chai Critic", "Zoya Fits",
  "Arjun On Wheels", "Nimmi Bakes", "Pixel Pandit", "Sana Styles",
  "Ishaan Explains", "Tara Talks Money", "Vikram Vlogs", "Lola Loves Food",
].map((name) => ({ name, credit: pick([15, 15, 30]), speed: between(0.2, 1) }));

const campaignWords = [
  "Diwali reels", "Monsoon drop", "App install push", "Festive gifting", "Summer launch",
  "Creator meetup", "Product seeding", "Year-end sale", "Brand film cut-downs", "Instagram Live series",
  "YouTube integration", "Republic Day offer", "Back to college", "Holi collab", "IPL tie-in",
];

const vouchers = [];
const receivableBills = [];
const payableBills = [];
let guidSeq = 1;
let invoiceSeq = { "25-26": 412, "26-27": 1 };
let billSeq = 1;

const fy = (d) => {
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
const guid = () => `ssm-${String(guidSeq++).padStart(6, "0")}`;

// The other side of each entry. Tally's sign: negative = debit, positive = credit.
const contra = { Sales: "Advertising Services", Purchase: "Influencer Fees", Receipt: "Current Account", Payment: "Current Account" };
const partySign = { Sales: -1, Payment: -1, Receipt: 1, Purchase: 1 };

function voucher(date, type, number, party, amount, narration, costCentre = null) {
  const signed = partySign[type] * Math.round(amount);
  const counterEntry = { ledger: contra[type], amount: -signed };
  if (costCentre) {
    counterEntry.cost_centres = [{ name: costCentre, amount: -signed }];
  }
  vouchers.push({
    guid: guid(),
    date: iso(date),
    type,
    base_type: type,
    number,
    narration,
    entries: [
      { ledger: party, amount: signed },
      counterEntry,
    ],
  });
}

for (const c of clients) {
  let d = addDays(START, int(0, 20));
  while (d < addDays(AS_OF, -2)) {
    const campaign = pick(campaignWords);
    const net = round(between(...c.size), 1000);
    const gross = Math.round(net * 1.18); // 18% GST on ad services
    const f = fy(d);
    const seqNum = invoiceSeq[f]++;
    const number = `SSM/${f}/${String(seqNum).padStart(4, "0")}`;
    const due = addDays(d, c.credit);
    // Assign Tally cost centres to most campaigns, leaving every 7th unallocated so
    // unallocated amounts show up openly in the sample books too.
    const costCentre = seqNum % 7 === 0 ? null : `${c.name.split(" ")[0]}: ${campaign}`;
    voucher(d, "Sales", number, c.name, gross, `${campaign}, ${c.name.split(" ")[0]}`, costCentre);

    // When does the brand pay? Sometimes in two parts.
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

    // Influencers on this campaign bill the agency for their share.
    const crew = [...influencers].sort(() => rand() - 0.5).slice(0, int(1, 3));
    const pool = net * between(0.45, 0.62);
    crew.forEach((inf, i) => {
      const share = round(pool / crew.length * between(0.8, 1.2), 500);
      const billDate = addDays(d, int(2, 12));
      if (billDate > AS_OF) return;
      const ref = `INF/${f}/${String(billSeq++).padStart(4, "0")}`;
      const billDue = addDays(billDate, inf.credit);
      voucher(billDate, "Purchase", ref, inf.name, share, `${campaign} for ${c.name.split(" ")[0]}`, costCentre);
      // Agencies tend to pay creators after the brand pays, but not always.
      const clientPaid = paid >= gross ? payDay : null;
      let payWhen = clientPaid && rand() < 0.7
        ? addDays(clientPaid, int(1, 6))
        : addDays(billDue, Math.round((1 - inf.speed) * int(0, 30)));
      if (payWhen < billDate) payWhen = addDays(billDate, 3);
      if (payWhen <= AS_OF) {
        voucher(payWhen, "Payment", `PMT/${f}/${String(int(100, 999))}`, inf.name, share, `Against ${ref}, UPI`);
      } else {
        payableBills.push({ party: inf.name, ref, date: iso(billDate), due_date: iso(billDue), pending: share });
      }
    });

    d = addDays(d, Math.round(int(18, 40) / c.cadence));
  }
}

// A couple of ordinary supplier bills so the Influencers filter has something to filter out.
const vendors = ["Studio Lightbox Rentals", "CloudNine Hosting"];
for (const v of vendors) {
  for (let m = 0; m < 11; m++) {
    const d = new Date(Date.UTC(2026, m, int(3, 10)));
    if (d > AS_OF) break;
    const amt = round(between(18000, 65000), 500);
    voucher(d, "Purchase", `V/${m + 1}/${int(10, 99)}`, v, amt, "Monthly bill");
    voucher(addDays(d, 20), "Payment", `PMT/${int(100, 999)}`, v, amt, "Bank transfer");
  }
}

// Running costs, so the bank balance looks like a real agency's.
for (let m = 0; m < 12; m++) {
  const d = new Date(Date.UTC(2026, m, 1));
  if (d > AS_OF) break;
  voucher(d, "Payment", `SAL/${m + 1}`, "Salaries", round(between(1.5e6, 1.9e6), 1000), "Monthly payroll");
  voucher(addDays(d, 19), "Payment", `GST/${m + 1}`, "GST Payable", round(between(4.5e5, 7.5e5), 1000), "GST challan");
}

vouchers.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
const asOfIso = iso(AS_OF);
const live = vouchers.filter((v) => v.date <= asOfIso);

const moved = (name) => live.flatMap((v) => v.entries).filter((e) => e.ledger === name).reduce((s, e) => s + e.amount, 0);
const ledger = (name, groups, opening = 0) => ({
  name,
  groups,
  opening_balance: opening,
  closing_balance: opening + moved(name),
});
const ledgers = [
  ...clients.map((c) => ledger(c.name, ["Sundry Debtors", "Current Assets"])),
  ...influencers.map((i) => ledger(i.name, ["Influencers", "Sundry Creditors", "Current Liabilities"])),
  ...vendors.map((v) => ledger(v, ["Sundry Creditors", "Current Liabilities"])),
  ledger("Current Account", ["Bank Accounts", "Current Assets"], -7400000),
  ledger("Advertising Services", ["Sales Accounts"]),
  ledger("Influencer Fees", ["Purchase Accounts"]),
  ledger("Salaries", ["Indirect Expenses"]),
  ledger("GST Payable", ["Duties & Taxes", "Current Liabilities"]),
];

const payload = {
  format: 2,
  company: "Saffron Street Media LLP",
  synced_at: "2026-12-15T18:42:00+05:30",
  period: { from: iso(START), to: asOfIso },
  ledgers,
  vouchers: live,
  bills: [
    ...receivableBills.map((b) => ({ kind: "receivable", ...b })),
    ...payableBills.map((b) => ({ kind: "payable", ...b })),
  ],
};

mkdirSync(join(root, "data"), { recursive: true });
writeFileSync(join(root, "data", "sample.json"), JSON.stringify(payload, null, 1) + "\n");
console.log(
  `Wrote data/sample.json: ${ledgers.length} ledgers, ${live.length} vouchers, ${payload.bills.length} open bills`,
);
