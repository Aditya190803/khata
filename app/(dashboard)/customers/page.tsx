import { PartyTable } from "@/components/PartyTable";
import { PrintButton } from "@/components/PrintButton";
import { buildReport } from "@/lib/analytics";
import { rupees } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Customers() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  const w = r.words;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{w.Customers}</h1>
          <p className="sub">
            {rupees(t.toReceive)} to receive, {rupees(t.overdueReceive)} of it late. {rupees(t.receivedFY)} has come in
            this year against {rupees(t.invoicedFY)} invoiced.
          </p>
        </div>
        <div className="no-print" style={{ display: "inline-flex", gap: "12px", alignItems: "center" }}>
          <a href="/api/export?what=customers">Download CSV</a>
          <PrintButton />
        </div>
      </div>
      <PartyTable rows={r.customers} kind="customer" asOf={r.asOf} words={w} />
    </>
  );
}
