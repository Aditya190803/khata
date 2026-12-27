import Link from "next/link";
import { CashFlowChart } from "@/components/CashFlowChart";
import { DueTimeline } from "@/components/DueTimeline";
import { DueStatus } from "@/components/Status";
import { buildReport } from "@/lib/analytics";
import { compact, dayMonth, rupees, shortDate, slug } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

export default async function Overview() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  const owing = r.clients.filter((c) => c.outstanding > 0.5).slice(0, 6);
  const payNext = r.openPayables.slice(0, 6);
  const lateClients = r.clients.filter((c) => c.overdue > 0).length;
  const week = r.timeline.find((s) => s.key === "week")!;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{r.company}</h1>
          <p className="sub">
            {r.fyLabel}, as of {shortDate(r.asOf)}
          </p>
        </div>
        {r.isSample && (
          <p className="sub">
            These figures are made up. <Link href="/download">Connect Tally</Link> to see your own.
          </p>
        )}
      </header>

      {r.mismatched.length > 0 && (
        <p className="notice" role="status">
          Entries from Tally don&apos;t add up to the closing balance for {r.mismatched.length}{" "}
          {r.mismatched.length === 1 ? "ledger" : "ledgers"} ({r.mismatched.slice(0, 3).join(", ")}
          {r.mismatched.length > 3 && " and others"}). Balances are Tally&apos;s own, but monthly and yearly totals may be
          wrong. Choose Check totals in the Khata Sync app for details.
        </p>
      )}

      <dl className="figures">
        <div>
          <dt>To receive from clients</dt>
          <dd>{rupees(t.toReceive)}</dd>
          <dd className="note">
            {t.overdueReceive > 0 ? (
              <>
                <span className="late">{rupees(t.overdueReceive)} late</span> from {lateClients}{" "}
                {lateClients === 1 ? "client" : "clients"}
              </>
            ) : (
              "Nothing late"
            )}
          </dd>
          {t.advancesFromClients > 0.5 && <dd className="note">{rupees(t.advancesFromClients)} held in advance</dd>}
        </div>
        <div>
          <dt>To pay influencers</dt>
          <dd>{rupees(t.toPay)}</dd>
          <dd className="note">
            {t.overduePay > 0 ? <span className="late">{rupees(t.overduePay)} late</span> : "Nothing late"}
          </dd>
          {t.advancesToInfluencers > 0.5 && <dd className="note">{rupees(t.advancesToInfluencers)} paid in advance</dd>}
        </div>
        <div>
          <dt>Received this year</dt>
          <dd>{rupees(t.receivedFY)}</dd>
          <dd className="note">
            {percent(t.receivedFY, t.invoicedFY)}% of {compact(t.invoicedFY)} invoiced
          </dd>
        </div>
        <div>
          <dt>{t.hasBank ? "In the bank" : "Paid to influencers this year"}</dt>
          <dd>{rupees(t.hasBank ? t.bank : t.paidInfluencersFY)}</dd>
          <dd className="note">
            {compact(t.receivedThisMonth)} in, {compact(t.paidThisMonth)} to influencers this month
          </dd>
        </div>
      </dl>

      <section className="block">
        <h2>When money is due</h2>
        <p className="sub">
          Over the next 7 days, {rupees(week.receive)} is due from clients and {rupees(week.pay)} to influencers.
        </p>
        <DueTimeline slots={r.timeline} />
      </section>

      <div className="split even">
        <section className="block">
          <div className="block-head">
            <h2>Clients who owe the most</h2>
            <Link href="/clients">All clients</Link>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>Client</th>
                <th>Oldest bill</th>
                <th className="r">Owed</th>
              </tr>
            </thead>
            <tbody>
              {owing.map((c) => (
                <tr key={c.name}>
                  <td className="name">
                    <Link href={`/party/${slug(c.name)}`}>{c.name}</Link>
                  </td>
                  <td>
                    {c.overdue > 0 ? (
                      <DueStatus overdueDays={c.oldestOverdueDays} />
                    ) : (
                      <span className="status">{c.nextDue ? `Due ${dayMonth(c.nextDue)}` : "No open bill"}</span>
                    )}
                  </td>
                  <td className="r strong">{rupees(c.outstanding)}</td>
                </tr>
              ))}
              {owing.length === 0 && (
                <tr>
                  <td colSpan={3} className="empty">
                    No client owes you anything.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="block">
          <div className="block-head">
            <h2>Influencers to pay next</h2>
            <Link href="/influencers">All influencers</Link>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>Influencer</th>
                <th>Bill due</th>
                <th className="r">Amount</th>
              </tr>
            </thead>
            <tbody>
              {payNext.map((b, i) => (
                <tr key={`${b.party}-${b.ref}-${i}`}>
                  <td className="name">
                    <Link href={`/party/${slug(b.party)}`}>{b.party}</Link>
                  </td>
                  <td>
                    <DueStatus overdueDays={b.overdueDays} dueIn={b.dueIn} />
                  </td>
                  <td className="r strong">{rupees(b.pending)}</td>
                </tr>
              ))}
              {payNext.length === 0 && (
                <tr>
                  <td colSpan={3} className="empty">
                    No open influencer bills.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>

      <div className="split wide">
        <section className="block">
          <h2>Money in and out by month</h2>
          <CashFlowChart months={r.months} year={r.fyLabel} />
          <p className="sub after">
            After paying influencers, {rupees(t.receivedFY - t.paidInfluencersFY)} is left from this year&apos;s receipts.
            Influencer bills come to {percent(t.influencerBilledFY, t.invoicedFY)}% of what you invoiced.
          </p>
        </section>

        <section className="block">
          <h2>Latest payments</h2>
          <table className="data">
            <thead className="sr">
              <tr>
                <th>Date</th>
                <th>Party</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {r.activity.slice(0, 9).map((a, i) => (
                <tr key={`${a.number}-${i}`}>
                  <td className="date">{dayMonth(a.date)}</td>
                  <td className="name">
                    <Link href={`/party/${slug(a.party)}`}>{a.party}</Link>
                  </td>
                  <td className="r">
                    <span aria-hidden>{a.direction === "in" ? "+" : "\u2212"}</span>
                    {rupees(a.amount)}
                    <span className="sr">{a.direction === "in" ? " received" : " paid out"}</span>
                  </td>
                </tr>
              ))}
              {r.activity.length === 0 && (
                <tr>
                  <td className="empty">No payments this year yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>

      {r.estimatedParties > 0 && (
        <p className="footnote">
          Tally has no bill-wise details for {r.estimatedParties} {r.estimatedParties === 1 ? "party" : "parties"} with a
          balance, so their open bills and lateness are worked out by matching payments to the oldest invoices first.
        </p>
      )}
    </>
  );
}
