import { shortDate } from "./format.ts";

export type PeriodPreset = "year" | "month" | "last-month" | "quarter" | "custom";

export type PeriodSelection = {
  preset: PeriodPreset;
  from: string;
  to: string;
  label: string;
  prevFrom: string;
  prevTo: string;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Shift an ISO YYYY-MM-DD date by `deltaYears`, clamping Feb 29 to Feb 28 in non-leap years. */
export function shiftYears(iso: string, deltaYears: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const targetYear = y + deltaYears;
  const lastDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${targetYear}-${String(m).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

function fyLabelFor(fyStart: string): string {
  const y = Number(fyStart.slice(0, 4));
  return `FY ${y}-${String(y + 1).slice(2)}`;
}

function quarterRange(asOf: string, fyStart: string): { from: string; to: string; label: string } {
  const [y, m] = asOf.split("-").map(Number);
  let qNum: number;
  let startMonth: number;
  if (m >= 4 && m <= 6) {
    qNum = 1;
    startMonth = 4;
  } else if (m >= 7 && m <= 9) {
    qNum = 2;
    startMonth = 7;
  } else if (m >= 10 && m <= 12) {
    qNum = 3;
    startMonth = 10;
  } else {
    qNum = 4;
    startMonth = 1;
  }
  const from = `${y}-${String(startMonth).padStart(2, "0")}-01`;
  return { from, to: asOf, label: `Q${qNum} ${fyLabelFor(fyStart)}` };
}

function lastMonthRange(asOf: string): { from: string; to: string; label: string } {
  const [y, m] = asOf.split("-").map(Number);
  const prevYear = m === 1 ? y - 1 : y;
  const prevMonth = m === 1 ? 12 : m - 1;
  const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const ym = `${prevYear}-${String(prevMonth).padStart(2, "0")}`;
  return {
    from: `${ym}-01`,
    to: `${ym}-${String(lastDay).padStart(2, "0")}`,
    label: `${MONTHS[prevMonth - 1]} ${prevYear}`,
  };
}

function thisMonthRange(asOf: string): { from: string; to: string; label: string } {
  const [y, m] = asOf.split("-").map(Number);
  return {
    from: `${y}-${String(m).padStart(2, "0")}-01`,
    to: asOf,
    label: `${MONTHS[m - 1]} ${y}`,
  };
}

export type RawPeriodParams = {
  range?: string | string[];
  from?: string | string[];
  to?: string | string[];
};

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

export function resolvePeriod(
  params: RawPeriodParams | undefined,
  asOf: string,
  fyStart: string,
): PeriodSelection {
  const rawRange = first(params?.range);
  let preset: PeriodPreset = "year";
  if (rawRange === "month" || rawRange === "last-month" || rawRange === "quarter" || rawRange === "custom" || rawRange === "year") {
    preset = rawRange;
  }

  let from = fyStart;
  let to = asOf;
  let label = fyLabelFor(fyStart);

  if (preset === "month") {
    ({ from, to, label } = thisMonthRange(asOf));
  } else if (preset === "last-month") {
    ({ from, to, label } = lastMonthRange(asOf));
  } else if (preset === "quarter") {
    ({ from, to, label } = quarterRange(asOf, fyStart));
  } else if (preset === "custom") {
    const rawFrom = first(params?.from);
    const rawTo = first(params?.to);
    if (isIsoDate(rawFrom) && isIsoDate(rawTo) && rawFrom <= rawTo) {
      from = rawFrom;
      to = rawTo;
      label = `${shortDate(from)} to ${shortDate(to)}`;
    } else {
      preset = "year";
    }
  }

  return {
    preset,
    from,
    to,
    label,
    prevFrom: shiftYears(from, -1),
    prevTo: shiftYears(to, -1),
  };
}

export function periodQueryString(period: Pick<PeriodSelection, "preset" | "from" | "to">): string {
  if (period.preset === "year") return "";
  if (period.preset === "custom") {
    return `?range=custom&from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}`;
  }
  return `?range=${encodeURIComponent(period.preset)}`;
}

export function percentChange(current: number, previous: number): number | null {
  if (Math.abs(previous) < 0.5) return null;
  return Math.round(((current - previous) / previous) * 100);
}
