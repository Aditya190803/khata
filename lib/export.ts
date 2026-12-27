import type { PartyRow, Report, StatementLine } from "./analytics.ts";

// Excel-compatible CSV export with UTF-8 BOM and spreadsheet formula injection protection.
// Real numeric values (including negative numbers) stay numeric; string values starting
// with =, +, -, @, tab, or CR are prefixed with a single quote so Excel will not run them.

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTE = /[,"\n\r]/;

export type CellValue = string | number | null | undefined;

export function csvCell(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return String(Math.round(value * 100) / 100);
  }
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  if (NEEDS_QUOTE.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsv(rows: CellValue[][]): string {
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function safeFilename(name: string, fallback = "export"): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

export type PartyExportLabels = {
  party: string;
  billed: string;
  settled: string;
  outstanding: string;
  lastSettled: string;
};

export function exportPartiesCsv(rows: PartyRow[], labels: PartyExportLabels): string {
  const header: CellValue[] = [
    labels.party,
    `${labels.billed} (FY)`,
    `${labels.settled} (FY)`,
    labels.outstanding,
    "Late",
    "Oldest late (days)",
    "Next due",
    "Open bills",
    labels.lastSettled,
    "Not linked to a bill",
  ];
  const body = rows.map((r): CellValue[] => [
    r.name,
    r.billedFY,
    r.settledFY,
    r.outstanding,
    r.overdue,
    r.oldestOverdueDays,
    r.nextDue ?? "",
    r.openBills,
    r.lastSettled ?? "",
    r.unmatched,
  ]);
  return buildCsv([header, ...body]);
}

export function exportOpenBillsCsv(
  report: Report,
  labels = { receivable: "To receive", payable: "To pay" },
): string {
  const header: CellValue[] = [
    "Direction",
    "Party",
    "Bill ref",
    "Date",
    "Due date",
    "Overdue (days)",
    "Pending",
  ];
  const rows: CellValue[][] = [
    ...report.openReceivables.map((b): CellValue[] => [
      labels.receivable,
      b.party,
      b.ref,
      b.date ?? "",
      b.due_date ?? "",
      b.overdueDays,
      b.pending,
    ]),
    ...report.openPayables.map((b): CellValue[] => [
      labels.payable,
      b.party,
      b.ref,
      b.date ?? "",
      b.due_date ?? "",
      b.overdueDays,
      b.pending,
    ]),
  ];
  return buildCsv([header, ...rows]);
}

export function exportStatementCsv(
  lines: StatementLine[],
  opening: number,
  labels = { raises: "Invoice", settles: "Received" },
): string {
  const header: CellValue[] = [
    "Date",
    "Type",
    "Number",
    "Narration",
    labels.raises,
    labels.settles,
    "Balance",
  ];
  const body = lines.map((l): CellValue[] => [
    l.date,
    l.type,
    l.number,
    l.narration,
    l.raises || "",
    l.settles || "",
    l.balance,
  ]);
  body.push(["", "Opening balance", "", "", "", "", opening]);
  return buildCsv([header, ...body]);
}
