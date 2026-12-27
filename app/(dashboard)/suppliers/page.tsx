import { PartyTable } from "@/components/PartyTable";
import { PrintButton } from "@/components/PrintButton";
import { buildReport } from "@/lib/analytics";
import { rupees } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Suppliers() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  const w = r.words;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{w.Suppliers}</h1>
          <p className="sub">
            {rupees(t.toPay)} to pay, {rupees(t.overduePay)} of it late. {rupees(t.dueThisWeekPay)} falls due in the next
            7 days. {rupees(t.paidSuppliersFY)} paid out this year.
          </p>
        </div>
        <div className="no-print" style={{ display: "inline-flex", gap: "12px", alignItems: "center" }}>
          <a href="/api/export?what=suppliers">Download CSV</a>
          <PrintButton />
        </div>
      </div>
      <PartyTable rows={r.suppliers} kind="supplier" asOf={r.asOf} words={w} />
    </>
  );
}
