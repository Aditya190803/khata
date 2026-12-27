import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/PrintButton";
import { monthLabel, rupees, shortDate, slug } from "@/lib/format";
import { loadBooks } from "@/lib/store";
import { buildTaxReport } from "@/lib/tax";

export const metadata: Metadata = { title: "GST and TDS, Khata" };
export const dynamic = "force-dynamic";

const ENTRIES_SHOWN = 100;

const amount = (n: number) => (Math.abs(n) < 0.5 ? "-" : rupees(n));

/** What a tax balance means: money you owe the government, or money it holds for you. */
function Owed({ balance }: { balance: number }) {
  if (Math.abs(balance) < 0.5) return <>Settled</>;
  return (
    <>
      {rupees(Math.abs(balance))} <span className="muted">{balance > 0 ? "to pay" : "in credit"}</span>
    </>
  );
}

export default async function TaxPage() {
  const report = buildTaxReport(await loadBooks());
  const { gst, tds, other } = report;
  // TDS is cut in whichever voucher books the bill, so everything but payments counts as deducted.
  const deducted = (t: { sales: number; purchases: number; journals: number }) => t.sales + t.purchases + t.journals;
  const hasJournals = gst.ledgers.some((l) => Math.abs(l.journals) >= 0.5);
  const broughtForward = (n: number) =>
    Math.abs(n) >= 0.5 && (
      <dd className="note">
        Includes {rupees(Math.abs(n))} {n > 0 ? "owed" : "of credit"} from last year
      </dd>
    );

  return (
    <>
      <header className="page-head">
        <div>
          <h1>GST and TDS</h1>
          <p className="sub">
            {report.fyLabel} up to {shortDate(report.asOf)}, from the Duties &amp; Taxes ledgers in Tally. This is not a
            return, so check it with your CA before filing.
          </p>
        </div>
        <PrintButton />
      </header>

      {!report.hasAnyDutyLedger && (
        <p className="sub">There are no ledgers under Duties &amp; Taxes in the synced books.</p>
      )}

      {gst.ledgers.length > 0 && (
        <section>
          <h2 className="over-figures">GST</h2>
          <dl className="figures">
            <div>
              <dt>Charged on sales</dt>
              <dd>{rupees(gst.sales)}</dd>
            </div>
            <div>
              <dt>Paid on purchases</dt>
              <dd>{rupees(-gst.purchases)}</dd>
            </div>
            <div>
              <dt>Paid to the government</dt>
              <dd>{rupees(-gst.paid)}</dd>
            </div>
            <div>
              <dt>{gst.balance < -0.5 ? "In credit" : "Still to pay"}</dt>
              <dd>{rupees(Math.abs(gst.balance))}</dd>
              {broughtForward(gst.opening)}
              {Math.abs(gst.journals) >= 0.5 && (
                <dd className="note">{rupees(gst.journals)} changed by journal entries</dd>
              )}
            </div>
          </dl>
          <div className="table-scroll after">
            <table className="data">
              <thead>
                <tr>
                  <th>Ledger</th>
                  <th className="r optional">On sales</th>
                  <th className="r optional">On purchases</th>
                  <th className="r optional">Paid or set off</th>
                  {hasJournals && <th className="r optional">Journals</th>}
                  <th className="r">Balance</th>
                </tr>
              </thead>
              <tbody>
                {gst.ledgers.map((l) => (
                  <tr key={l.name}>
                    <td className="name">{l.name}</td>
                    <td className="r optional">{amount(l.sales)}</td>
                    <td className="r optional">{amount(-l.purchases)}</td>
                    <td className="r optional">{amount(-l.paid)}</td>
                    {hasJournals && <td className="r optional">{amount(l.journals)}</td>}
                    <td className="r">
                      <Owed balance={l.balance} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tds.ledgers.length > 0 && (
        <section className="block">
          <h2 className="over-figures">TDS</h2>
          <dl className="figures three">
            <div>
              <dt>Deducted from bills</dt>
              <dd>{rupees(deducted(tds))}</dd>
            </div>
            <div>
              <dt>Paid to the government</dt>
              <dd>{rupees(-tds.paid)}</dd>
            </div>
            <div>
              <dt>{tds.balance < -0.5 ? "In credit" : "Still to pay"}</dt>
              <dd>{rupees(Math.abs(tds.balance))}</dd>
              {broughtForward(tds.opening)}
            </div>
          </dl>
          {tds.ledgers.length > 1 && (
            <div className="table-scroll after">
              <table className="data">
                <thead>
                  <tr>
                    <th>Ledger</th>
                    <th className="r optional">Deducted</th>
                    <th className="r optional">Paid</th>
                    <th className="r">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {tds.ledgers.map((l) => (
                    <tr key={l.name}>
                      <td className="name">{l.name}</td>
                      <td className="r optional">{amount(deducted(l))}</td>
                      <td className="r optional">{amount(-l.paid)}</td>
                      <td className="r">
                        <Owed balance={l.balance} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {other.length > 0 && (
        <section className="block">
          <h2>Other taxes</h2>
          <p className="sub">Ledgers whose names don&apos;t say GST or TDS.</p>
          <table className="data">
            <thead>
              <tr>
                <th>Ledger</th>
                <th className="r">Balance</th>
              </tr>
            </thead>
            <tbody>
              {other.map((l) => (
                <tr key={l.name}>
                  <td className="name">{l.name}</td>
                  <td className="r">
                    <Owed balance={l.balance} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {gst.ledgers.length + tds.ledgers.length > 0 && (
        <section className="block">
          <h2>By month</h2>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="r">GST on sales</th>
                  <th className="r">GST on purchases</th>
                  <th className="r">GST paid</th>
                  <th className="r">TDS deducted</th>
                  <th className="r">TDS paid</th>
                </tr>
              </thead>
              <tbody>
                {report.months.map((m) => (
                  <tr key={m.key}>
                    <td>
                      {monthLabel(m.key)} {m.key.slice(0, 4)}
                    </td>
                    <td className="r">{amount(m.gst.sales)}</td>
                    <td className="r">{amount(-m.gst.purchases)}</td>
                    <td className="r">{amount(-m.gst.paid)}</td>
                    <td className="r">{amount(deducted(m.tds))}</td>
                    <td className="r">{amount(-m.tds.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {report.entries.length > 0 && (
        <section className="block">
          <h2>Entries</h2>
          <p className="sub">
            {report.entries.length > ENTRIES_SHOWN
              ? `The latest ${ENTRIES_SHOWN} of ${report.entries.length}. `
              : ""}
            A minus lowers what you owe.
          </p>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="optional">Entry</th>
                  <th>Party</th>
                  <th className="optional">Ledger</th>
                  <th className="r">Amount</th>
                </tr>
              </thead>
              <tbody>
                {report.entries.slice(0, ENTRIES_SHOWN).map((e, i) => (
                  <tr key={`${e.date}-${e.number}-${e.ledger}-${i}`}>
                    <td className="muted">{shortDate(e.date)}</td>
                    <td className="optional">
                      {e.type} <span className="mono faint">{e.number}</span>
                    </td>
                    <td className="name">
                      {e.parties.map((p, at) => (
                        <span key={p.name}>
                          {at > 0 && ", "}
                          {p.linkable ? <Link href={`/party/${slug(p.name)}`}>{p.name}</Link> : p.name}
                        </span>
                      ))}
                    </td>
                    <td className="optional">{e.ledger}</td>
                    <td className="r">{rupees(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
