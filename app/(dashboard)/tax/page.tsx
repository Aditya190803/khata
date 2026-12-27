import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/PrintButton";
import { monthLabel, rupees, shortDate, slug } from "@/lib/format";
import { loadBooks } from "@/lib/store";
import { buildTaxReport } from "@/lib/tax";

export const metadata: Metadata = { title: "GST & TDS, Khata" };
export const dynamic = "force-dynamic";

function balanceLabel(amount: number): string {
  if (Math.abs(amount) < 0.5) return "Settled";
  return amount > 0 ? "Payable (Cr)" : "Credit / excess paid (Dr)";
}

export default async function TaxPage() {
  const report = buildTaxReport(await loadBooks());
  const hasOther = report.other.length > 0;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>GST &amp; TDS</h1>
          <p className="sub">
            {report.company}, {report.fyLabel}, as of {shortDate(report.asOf)}
          </p>
        </div>
        <PrintButton />
      </header>

      <p className="notice" role="note">
        This is a summary of your Duties &amp; Taxes ledgers from Tally, not a tax return. Check figures against the GST
        and income tax portals with your CA before filing.
      </p>

      {!report.hasAnyDutyLedger ? (
        <p className="sub">No ledgers were found under Duties &amp; Taxes in the synced books.</p>
      ) : (
        <>
          <dl className="figures">
            <div>
              <dt>GST collected ({report.fyLabel})</dt>
              <dd>{rupees(report.gst.collected)}</dd>
              <dd className="note">{rupees(report.gst.paid)} paid / input credit</dd>
            </div>
            <div>
              <dt>GST balance (as of now)</dt>
              <dd>{rupees(Math.abs(report.gst.balance))}</dd>
              <dd className="note">{balanceLabel(report.gst.balance)}</dd>
            </div>
            <div>
              <dt>TDS deducted ({report.fyLabel})</dt>
              <dd>{rupees(report.tds.collected)}</dd>
              <dd className="note">{rupees(report.tds.paid)} paid</dd>
            </div>
            <div>
              <dt>TDS balance (as of now)</dt>
              <dd>{rupees(Math.abs(report.tds.balance))}</dd>
              <dd className="note">{balanceLabel(report.tds.balance)}</dd>
            </div>
          </dl>

          <section className="block">
            <h2>Duties &amp; Taxes ledgers</h2>
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Ledger</th>
                    <th>Group</th>
                    <th className="r">Collected / deducted</th>
                    <th className="r">Paid / input</th>
                    <th className="r">Closing balance</th>
                  </tr>
                </thead>
                <tbody>
                  {[...report.gst.ledgers, ...report.tds.ledgers, ...report.other].map((l) => (
                    <tr key={l.name}>
                      <td className="strong">{l.name}</td>
                      <td className="muted">
                        {l.category === "gst" ? "GST" : l.category === "tds" ? "TDS" : l.name}
                      </td>
                      <td className="r">{rupees(l.collected)}</td>
                      <td className="r">{rupees(l.paid)}</td>
                      <td className="r strong">
                        {rupees(Math.abs(l.balance))}{" "}
                        <span className="muted">{Math.abs(l.balance) < 0.5 ? "" : l.balance > 0 ? "Cr" : "Dr"}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {hasOther && (
              <p className="footnote">
                Unrecognised Duties &amp; Taxes ledgers ({report.other.map((l) => l.name).join(", ")}) are shown under
                their own names rather than grouped into GST or TDS.
              </p>
            )}
          </section>

          <section className="block">
            <h2>By month ({report.fyLabel})</h2>
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="r">GST collected</th>
                    <th className="r">GST paid</th>
                    <th className="r">TDS deducted</th>
                    <th className="r">TDS paid</th>
                    {hasOther && <th className="r">Other collected</th>}
                    {hasOther && <th className="r">Other paid</th>}
                  </tr>
                </thead>
                <tbody>
                  {report.months.map((m) => (
                    <tr key={m.key}>
                      <td>
                        {monthLabel(m.key)} {m.key.slice(0, 4)}
                      </td>
                      <td className="r">{rupees(m.gstCollected)}</td>
                      <td className="r">{rupees(m.gstPaid)}</td>
                      <td className="r">{rupees(m.tdsCollected)}</td>
                      <td className="r">{rupees(m.tdsPaid)}</td>
                      {hasOther && <td className="r">{rupees(m.otherCollected)}</td>}
                      {hasOther && <td className="r">{rupees(m.otherPaid)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="block">
            <h2>Tax entries ({report.entries.length})</h2>
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Entry</th>
                    <th>Ledger</th>
                    <th>Party</th>
                    <th className="r">Collected</th>
                    <th className="r">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {report.entries.slice(0, 200).map((e, i) => (
                    <tr key={`${e.date}-${e.number}-${e.ledger}-${i}`}>
                      <td className="muted">{shortDate(e.date)}</td>
                      <td>
                        {e.type} <span className="mono faint">{e.number}</span>
                      </td>
                      <td>{e.ledger}</td>
                      <td className="name">
                        {e.parties.map((p, idx) => (
                          <span key={p.name}>
                            {idx > 0 && ", "}
                            {p.linkable ? (
                              <Link href={`/party/${slug(p.name)}`}>{p.name}</Link>
                            ) : (
                              <span className="muted">{p.name}</span>
                            )}
                          </span>
                        ))}
                      </td>
                      <td className="r">{e.collected ? rupees(e.collected) : ""}</td>
                      <td className="r">{e.paid ? rupees(e.paid) : ""}</td>
                    </tr>
                  ))}
                  {report.entries.length === 0 && (
                    <tr>
                      <td colSpan={6} className="empty">
                        No tax entries in {report.fyLabel}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
