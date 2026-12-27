import { PartyTable } from "@/components/PartyTable";
import { PrintButton } from "@/components/PrintButton";
import { buildReport } from "@/lib/analytics";
import { rupees } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Influencers() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Influencers</h1>
          <p className="sub">
            {rupees(t.toPay)} to pay, {rupees(t.overduePay)} of it late. {rupees(t.dueThisWeekPay)} falls due in the next 7 days. {rupees(t.paidInfluencersFY)} paid out this year.
          </p>
        </div>
        <div className="no-print" style={{ display: "inline-flex", gap: "12px", alignItems: "center" }}>
          <a href="/api/export?what=influencers">Download CSV</a>
          <PrintButton />
        </div>
      </div>
      <PartyTable rows={r.influencers} kind="influencer" asOf={r.asOf} />
    </>
  );
}
