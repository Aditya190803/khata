import Link from "next/link";
import { CashFlowChart } from "@/components/CashFlowChart";
import { ArrowDownLeft, ArrowUpRight } from "@/components/icons";
import { SegmentedBar } from "@/components/SegmentedBar";
import { FlagChip, LateChip } from "@/components/Status";
import { buildReport } from "@/lib/analytics";
import { compact, dayMonth, rupees, shortDate, slug } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const r = buildReport(await loadBooks());
  const t = r.totals;
  const notDue = t.toReceive - t.overdueReceive;
  const owing = r.clients.filter((c) => c.outstanding > 0.5).slice(0, 5);
  const payNext = r.openPayables.slice(0, 6);
  const lateClients = r.clients.filter((c) => c.overdue > 0).length;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">{r.fyLabel} · as of {shortDate(r.asOf)}</p>
          <h1>{r.company}</h1>
          <p className="sub">
            Money in from brands, and what&apos;s still owed both ways, straight from the books in TallyPrime.
          </p>
        </div>
        {r.isSample && <Link href="/download" className="sample-note">Made-up sample data. Connect Tally to see real figures →</Link>}
      </div>

      {r.mismatched.length > 0 && (
        <p className="notice" role="status">
          Entries from Tally don&apos;t add up to the closing balance for {r.mismatched.length}{" "}
          {r.mismatched.length === 1 ? "ledger" : "ledgers"} ({r.mismatched.slice(0, 3).join(", ")}
          {r.mismatched.length > 3 && " and others"}). Balances are Tally&apos;s own, but monthly and yearly totals may be
          wrong. Run the sync agent with --check for details.
        </p>
      )}

      <section className="grid grid-kpi" aria-label="Key figures">
        <div className="card hero">
          <p className="tile-label">Still to receive from clients</p>
          <p className="tile-value">{compact(t.toReceive)}</p>
          <p className="tile-foot">
            {t.overdueReceive > 0 ? (
              <>
                <FlagChip label="Late" />
                <span>
                  {rupees(t.overdueReceive)} is past its due date, across {lateClients}{" "}
                  {lateClients === 1 ? "client" : "clients"}
                </span>
              </>
            ) : (
              <span>Nothing is past its due date.</span>
            )}
          </p>
          <div className="hero-split">
            <div>
              <span className="muted">Not due yet</span>
              <strong>{rupees(notDue)}</strong>
            </div>
            <div>
              <span className="muted">Late</span>
              <strong>{rupees(t.overdueReceive)}</strong>
            </div>
            <div>
              <span className="muted">Open invoices</span>
              <strong>{r.openReceivables.length}</strong>
            </div>
            {t.advancesFromClients > 0.5 && (
              <div>
                <span className="muted">Advances held</span>
                <strong>{rupees(t.advancesFromClients)}</strong>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <p className="tile-label">Received this year</p>
          <p className="tile-value">{compact(t.receivedFY)}</p>
          <p className="tile-foot">
            {compact(t.receivedThisMonth)} so far this month · {t.invoicedFY ? Math.round((t.receivedFY / t.invoicedFY) * 100) : 0}% of{" "}
            {compact(t.invoicedFY)} invoiced
          </p>
        </div>

        <div className="card">
          <p className="tile-label">Still to pay influencers</p>
          <p className="tile-value">{compact(t.toPay)}</p>
          <p className="tile-foot">
            {t.overduePay > 0 ? (
              <>
                <FlagChip label="Overdue" /> {compact(t.overduePay)}
              </>
            ) : (
              <>Nothing overdue</>
            )}
            {t.dueThisWeekPay > 0 && <> · {compact(t.dueThisWeekPay)} due in 7 days</>}
            {t.advancesToInfluencers > 0.5 && <> · {compact(t.advancesToInfluencers)} paid in advance</>}
          </p>
        </div>

        <div className="card">
          <p className="tile-label">{t.hasBank ? "In the bank" : "Paid to influencers this year"}</p>
          <p className="tile-value">{compact(t.hasBank ? t.bank : t.paidInfluencersFY)}</p>
          <p className="tile-foot">
            {t.hasBank
              ? `${compact(t.paidInfluencersFY)} paid to influencers this year`
              : `${compact(t.paidThisMonth)} this month`}
          </p>
        </div>
      </section>

      <section className="grid grid-main">
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Money in and out, by month</h2>
              <p>Payments from clients against payments to influencers, {r.fyLabel}</p>
            </div>
          </div>
          <CashFlowChart months={r.months} year={r.fyLabel} />
          <div className="hero-split" style={{ marginTop: 18 }}>
            <div>
              <span className="muted">Received this year</span>
              <strong>{rupees(t.receivedFY)}</strong>
            </div>
            <div>
              <span className="muted">Paid to influencers</span>
              <strong>{rupees(t.paidInfluencersFY)}</strong>
            </div>
            <div>
              <span className="muted">Left after influencer payouts</span>
              <strong>{rupees(t.receivedFY - t.paidInfluencersFY)}</strong>
            </div>
            <div>
              <span className="muted">Influencer bills as share of invoices</span>
              <strong>{t.invoicedFY ? Math.round((t.influencerBilledFY / t.invoicedFY) * 100) : 0}%</strong>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div>
                <h2>How late client money is</h2>
                <p>{compact(t.toReceive)} across {r.openReceivables.length} open invoices</p>
              </div>
            </div>
            <SegmentedBar buckets={r.ageing} label="Client invoices still open, by how late they are" />
          </div>
          <div className="card">
            <div className="card-head">
              <div>
                <h2>When influencer bills fall due</h2>
                <p>{compact(t.toPay)} across {r.openPayables.length} open bills</p>
              </div>
            </div>
            <SegmentedBar buckets={r.schedule} label="Influencer bills still open, by due date" />
          </div>
        </div>
      </section>

      <section className="grid grid-halves">
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Clients who owe the most</h2>
              <p>Sorted by what&apos;s still open</p>
            </div>
            <Link href="/clients" className="muted">
              All clients →
            </Link>
          </div>
          <ul className="rows">
            {owing.map((c) => (
              <li key={c.name}>
                <Link href={`/party/${slug(c.name)}`} className="row-link">
                  <span className="row-title">{c.name}</span>
                  <span className="row-amount">{rupees(c.outstanding)}</span>
                  <span className="row-meta">
                    {c.overdue > 0 ? (
                      <>
                        <LateChip overdueDays={c.oldestOverdueDays} />
                        {rupees(c.overdue)} late
                      </>
                    ) : (
                      <>Nothing late · next due {dayMonth(c.nextDue)}</>
                    )}
                  </span>
                  <span className="row-meta" style={{ justifyContent: "flex-end" }}>
                    last paid {dayMonth(c.lastSettled)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h2>Influencers to pay next</h2>
              <p>Open bills, soonest due first</p>
            </div>
            <Link href="/influencers" className="muted">
              All influencers →
            </Link>
          </div>
          <ul className="rows">
            {payNext.map((b) => (
              <li key={`${b.party}-${b.ref}`}>
                <Link href={`/party/${slug(b.party)}`} className="row-link">
                  <span className="row-title">{b.party}</span>
                  <span className="row-amount">{rupees(b.pending)}</span>
                  <span className="row-meta">
                    <LateChip overdueDays={b.overdueDays} dueIn={b.dueIn} />
                    <span className="mono faint">{b.ref}</span>
                  </span>
                  <span className="row-meta" style={{ justifyContent: "flex-end" }}>
                    due {dayMonth(b.due_date)}
                  </span>
                </Link>
              </li>
            ))}
            {payNext.length === 0 && <li className="empty">No open influencer bills.</li>}
          </ul>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2>Latest payments</h2>
            <p>Receipts from clients and payments to influencers</p>
          </div>
        </div>
        <ul className="rows">
          {r.activity.map((a, i) => (
            <li key={`${a.number}-${i}`} className="activity-row">
              <span className="muted num">{dayMonth(a.date)}</span>
              <span className="dir" aria-label={a.direction === "in" ? "Money in" : "Money out"}>
                {a.direction === "in" ? <ArrowDownLeft /> : <ArrowUpRight />}
              </span>
              <span style={{ minWidth: 0 }}>
                <Link href={`/party/${slug(a.party)}`} style={{ fontWeight: 500 }}>
                  {a.party}
                </Link>
                <span className="faint" style={{ marginLeft: 8, fontSize: 12.5 }}>
                  {a.direction === "in" ? "paid you" : "was paid"} · <span className="mono">{a.number}</span>
                </span>
              </span>
              <span className="row-amount">
                {a.direction === "in" ? "+" : "−"}
                {rupees(a.amount).replace("−", "")}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {r.estimatedParties > 0 && (
        <p className="footnote">
          Tally has no bill-wise details for {r.estimatedParties} {r.estimatedParties === 1 ? "party" : "parties"} with a
          balance, so their open bills and lateness are worked out by matching payments to the oldest invoices first.
        </p>
      )}
    </>
  );
}
