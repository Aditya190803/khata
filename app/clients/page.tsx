import { PartyTable } from "@/components/PartyTable";
import { buildReport } from "@/lib/analytics";
import { compact, rupees } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Clients() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Clients · {r.fyLabel}</p>
          <h1>{compact(t.toReceive)} still to receive</h1>
          <p className="sub">
            {rupees(t.overdueReceive)} of it is late. {rupees(t.receivedFY)} has come in this year against{" "}
            {rupees(t.invoicedFY)} invoiced.
          </p>
        </div>
      </div>
      <PartyTable rows={r.clients} kind="client" asOf={r.asOf} />
    </>
  );
}
