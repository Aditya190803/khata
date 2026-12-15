import { PartyTable } from "@/components/PartyTable";
import { buildReport } from "@/lib/analytics";
import { compact, rupees } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Influencers() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Influencers · {r.fyLabel}</p>
          <h1>{compact(t.toPay)} still to pay</h1>
          <p className="sub">
            {t.overduePay > 0 ? `${rupees(t.overduePay)} is overdue and ` : ""}
            {rupees(t.dueThisWeekPay)} falls due in the next 7 days. {rupees(t.paidInfluencersFY)} paid out this year.
          </p>
        </div>
      </div>
      <PartyTable rows={r.influencers} kind="influencer" asOf={r.asOf} />
    </>
  );
}
