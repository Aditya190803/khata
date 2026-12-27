import Link from "next/link";
import { CashFlowChart } from "@/components/CashFlowChart";
import { DownloadCsv } from "@/components/DownloadCsv";
import { DueTimeline } from "@/components/DueTimeline";
import { PeriodPicker } from "@/components/PeriodPicker";
import { PrintButton } from "@/components/PrintButton";
import { DueStatus } from "@/components/Status";
import { buildReport, fyStartFor } from "@/lib/analytics";
import { compact, dayMonth, rupees, shortDate, slug } from "@/lib/format";
import { resolvePeriod, type RawPeriodParams } from "@/lib/period";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** How a figure compares with the same dates last year, or nothing if last year isn't known. */
function LastYear({ amount, changePct }: { amount: number; changePct: number | null }) {
  const text =
    changePct === null
      ? "Nothing in the same days last year"
      : changePct === 0
        ? "Same as last year"
        : `${Math.abs(changePct)}% ${changePct > 0 ? "more" : "less"} than last year (${compact(amount)})`;
  return <dd className="note">{text}</dd>;
}

export default async function Overview({
  searchParams,
}: {
  searchParams: Promise<RawPeriodParams>;
}) {
  const books = await loadBooks();
  const asOf = books.synced_at.slice(0, 10);
  const period = resolvePeriod(await searchParams, asOf, fyStartFor(asOf));
  const r = buildReport(books, period);
  const t = r.totals;
  const pt = r.periodTotals;
  const cmp = r.comparison;
  const w = r.words;
  const owing = r.customers.filter((c) => c.outstanding > 0.5).slice(0, 6);
  const payNext = r.openPayables.slice(0, 6);
  const lateCustomers = r.customers.filter((c) => c.overdue > 0).length;
  // A single month makes no chart, so that shows the whole year instead.
  const wholeYear = r.periodMonths.length < 2;
  const chartMonths = wholeYear ? r.months : r.periodMonths;
  const chartPeriod = wholeYear ? r.fyLabel : r.period.label;
  const week = r.timeline.find((s) => s.key === "week")!;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{r.company}</h1>
          <p className="sub">
            {r.isSample ? (
              <>
                These figures are made up. <Link href="/download">Connect Tally</Link> to see your own.
              </>
            ) : (
              `Balances and open bills as of ${shortDate(r.asOf)}`
            )}
          </p>
        </div>
        <PrintButton />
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
          <dt>To receive from {w.customers}</dt>
          <dd>{rupees(t.toReceive)}</dd>
          <dd className="note">
            {t.overdueReceive > 0 ? (
              <>
                <span className="late">{rupees(t.overdueReceive)} late</span> from {lateCustomers}{" "}
                {lateCustomers === 1 ? w.customer : w.customers}
              </>
            ) : (
              "Nothing late"
            )}
          </dd>
          {t.advancesFromCustomers > 0.5 && <dd className="note">{rupees(t.advancesFromCustomers)} held in advance</dd>}
        </div>
        <div>
          <dt>To pay {w.suppliers}</dt>
          <dd>{rupees(t.toPay)}</dd>
          <dd className="note">
            {t.overduePay > 0 ? <span className="late">{rupees(t.overduePay)} late</span> : "Nothing late"}
          </dd>
          {t.advancesToSuppliers > 0.5 && <dd className="note">{rupees(t.advancesToSuppliers)} paid in advance</dd>}
        </div>
        {t.hasBank && (
          <div>
            <dt>In the bank</dt>
            <dd>{rupees(t.bank)}</dd>
            <dd className="note">Bank and cash ledgers</dd>
          </div>
        )}
        <div>
          <dt>Received this month</dt>
          <dd>{rupees(t.receivedThisMonth)}</dd>
          <dd className="note">
            {rupees(t.paidThisMonth)} paid to {w.suppliers}
          </dd>
        </div>
        {!t.hasBank && (
          <div>
            <dt>Received this year</dt>
            <dd>{rupees(t.receivedFY)}</dd>
            <dd className="note">
              {percent(t.receivedFY, t.invoicedFY)}% of {compact(t.invoicedFY)} invoiced
            </dd>
          </div>
        )}
      </dl>

      <section className="block">
        <div className="block-head">
          <h2>When money is due</h2>
          <DownloadCsv href="/api/export?what=bills" label="Open bills CSV" />
        </div>
        <p className="sub">
          Over the next 7 days, {rupees(week.receive)} is due from {w.customers} and {rupees(week.pay)} to {w.suppliers}.
        </p>
        <DueTimeline slots={r.timeline} words={w} />
      </section>

      <div className="split even">
        <section className="block">
          <div className="block-head">
            <h2>{w.Customers} who owe the most</h2>
            <Link href="/customers">All {w.customers}</Link>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>{w.Customer}</th>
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
                    No {w.customer} owes you anything.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="block">
          <div className="block-head">
            <h2>{w.Suppliers} to pay next</h2>
            <Link href="/suppliers">All {w.suppliers}</Link>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>{w.Supplier}</th>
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
                    No open {w.supplier} bills.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>

      <section className="block">
        <div className="block-head">
          <h2>Money in and out</h2>
          <PeriodPicker key={`${r.period.from}-${r.period.to}`} period={r.period} />
        </div>
        <p className="sub">
          {shortDate(r.period.from)} to {shortDate(r.period.to)}
          {r.period.from < r.entriesFrom && `. Synced entries only start on ${shortDate(r.entriesFrom)}`}
        </p>
        <dl className="figures period">
          <div>
            <dt>Invoiced to {w.customers}</dt>
            <dd>{rupees(pt.invoiced)}</dd>
            {cmp && <LastYear amount={cmp.invoiced} changePct={cmp.invoicedChangePct} />}
          </div>
          <div>
            <dt>Received</dt>
            <dd>{rupees(pt.received)}</dd>
            {cmp && <LastYear amount={cmp.received} changePct={cmp.receivedChangePct} />}
          </div>
          <div>
            <dt>Paid to {w.suppliers}</dt>
            <dd>{rupees(pt.paid)}</dd>
            {cmp && <LastYear amount={cmp.paid} changePct={cmp.paidChangePct} />}
          </div>
          <div>
            <dt>Left after paying {w.suppliers}</dt>
            <dd>{rupees(pt.received - pt.paid)}</dd>
            <dd className="note">Before salaries, rent, tax and other costs</dd>
          </div>
        </dl>
      </section>

      <div className="split wide">
        <section className="block sub-block">
          <h3>By month, {chartPeriod}</h3>
          <CashFlowChart months={chartMonths} year={chartPeriod} words={w} />
        </section>

        <section className="block sub-block">
          <h3>Latest payments</h3>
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
