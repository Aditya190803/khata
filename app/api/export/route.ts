import { buildReport, partyDetail } from "@/lib/analytics";
import { currentRole } from "@/lib/auth";
import { exportOpenBillsCsv, exportPartiesCsv, exportStatementCsv, safeFilename } from "@/lib/export";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename(filename)}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(req: Request) {
  // Defence in depth alongside proxy.ts: exports stay behind sign-in.
  const role = await currentRole();
  if (!role) {
    return new Response("Sign in first.", { status: 401 });
  }

  const url = new URL(req.url);
  const what = (url.searchParams.get("what") ?? "").trim().toLowerCase();
  const books = await loadBooks();
  const asOf = books.synced_at.slice(0, 10);

  if (what === "clients" || what === "customers") {
    const report = buildReport(books);
    const w = report.words;
    const csv = exportPartiesCsv(report.customers, {
      party: w.Customer,
      billed: "Invoiced",
      settled: "Received",
      outstanding: "Outstanding",
      lastSettled: "Last payment",
    });
    return csvResponse(csv, `${w.customers}-${asOf}`);
  }

  if (what === "influencers" || what === "suppliers") {
    const report = buildReport(books);
    const w = report.words;
    const csv = exportPartiesCsv(report.suppliers, {
      party: w.Supplier,
      billed: "Billed to you",
      settled: "Paid",
      outstanding: "To pay",
      lastSettled: "Last paid",
    });
    return csvResponse(csv, `${w.suppliers}-${asOf}`);
  }

  if (what === "bills") {
    const report = buildReport(books);
    const csv = exportOpenBillsCsv(report);
    return csvResponse(csv, `open-bills-${asOf}`);
  }

  if (what === "statement") {
    const party = url.searchParams.get("party") ?? "";
    const detail = partyDetail(books, party);
    if (!detail) {
      return new Response("Party not found.", { status: 404 });
    }
    const isCustomer = detail.row.kind === "customer";
    const csv = exportStatementCsv(
      detail.lines,
      detail.opening,
      isCustomer ? { raises: "Invoice", settles: "Received" } : { raises: "Bill", settles: "Paid" },
    );
    return csvResponse(csv, `statement-${detail.row.name}-${asOf}`);
  }

  return new Response("Unknown export type.", { status: 400 });
}
