import { PartyTable } from "@/components/PartyTable";
import { PrintButton } from "@/components/PrintButton";
import { buildReport } from "@/lib/analytics";
import { rupees } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Clients() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Clients</h1>
          <p className="sub">
            {rupees(t.toReceive)} to receive, {rupees(t.overdueReceive)} of it late. {rupees(t.receivedFY)} has come in this year against{" "}
            {rupees(t.invoicedFY)} invoiced.
          </p>
        </div>
        <div className="no-print" style={{ display: "inline-flex", gap: "12px", alignItems: "center" }}>
          <a href="/api/export?what=clients">Download CSV</a>
          <PrintButton />
        </div>
      </div>
      <PartyTable rows={r.clients} kind="client" asOf={r.asOf} />
    </>
  );
}
