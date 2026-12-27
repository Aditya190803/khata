// Indian number formatting: ₹12,34,567 and compact ₹12.3L / ₹1.24Cr.

const full = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function rupees(n: number): string {
  const sign = n < 0 ? "−" : "";
  return `${sign}₹${full.format(Math.abs(Math.round(n)))}`;
}

export function compact(n: number): string {
  const sign = n < 0 ? "−" : "";
  const a = Math.abs(n);
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7, a >= 1e8 ? 1 : 2)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5, a >= 1e6 ? 1 : 2)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3, 1)}K`;
  return `${sign}₹${Math.round(a)}`;
}

function trim(n: number, digits: number) {
  return n.toFixed(digits).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "-";
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function dayMonth(isoDate: string | null | undefined): string {
  if (!isoDate) return "-";
  const [, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function monthLabel(key: string): string {
  const [, m] = key.split("-").map(Number);
  return MONTHS[m - 1];
}

export function days(n: number): string {
  return n === 1 ? "1 day" : `${n} days`;
}

export function ago(fromIso: string, now = new Date()): string {
  const mins = Math.round((now.getTime() - new Date(fromIso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** The agent does a full read at least hourly, so silence beyond the threshold means something is wrong. */
export const isStale = (fromIso: string, now = new Date(), maxHours = 24) =>
  now.getTime() - Date.parse(fromIso) > maxHours * 3_600_000;

export const slug = (name: string) => encodeURIComponent(name);
