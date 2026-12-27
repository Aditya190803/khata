import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "runeicons-react/icons/ArrowLeft";
import { DownloadCsv } from "@/components/DownloadCsv";
import { PaymentReminder } from "@/components/PaymentReminder";
import { PrintButton } from "@/components/PrintButton";
import { DueStatus } from "@/components/Status";
import { partyDetail } from "@/lib/analytics";
import { days, rupees, shortDate, slug } from "@/lib/format";
import { buildReminder } from "@/lib/reminders";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Party({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const detail = partyDetail(await loadBooks(), decodeURIComponent(name));
  if (!detail) notFound();
  const { row, bills, lines, opening, report, contact, words } = detail;
  const isCustomer = row.kind === "customer";
  const lateBills = isCustomer ? bills.filter((b) => b.overdueDays > 0) : [];
  const reminder =
    lateBills.length > 0
      ? buildReminder({
          company: report.company,
          party: row.name,
          bills: lateBills,
          totalOverdue: row.overdue,
        })
      : null;
  const w = isCustomer
    ? { back: "/customers", backLabel: words.Customers, open: "Still to receive", billed: "Invoiced", settled: "Received", up: "Invoice", down: "Received" }
    : { back: "/suppliers", backLabel: words.Suppliers, open: "Still to pay", billed: "Billed to you", settled: "Paid", up: "Bill", down: "Paid" };

  return (
    <>
      <Link href={w.back} className="back">
        <ArrowLeft size={15} /> {w.backLabel}
      </Link>
      <div className="page-head">
        <div>
          <h1>{row.name}</h1>
          <p className="sub">
            {isCustomer ? words.Customer : words.Supplier}, {report.fyLabel}
          </p>
        </div>
        <div className="actions">
          <DownloadCsv href={`/api/export?what=statement&party=${slug(row.name)}`} label="Statement CSV" />
          <PrintButton />
        </div>
      </div>

      <dl className="figures">
        <div>
          <dt>{w.open}</dt>
          <dd>{rupees(row.outstanding)}</dd>
          <dd className="note">
            {row.overdue > 0 ? (
              <span className="late">
                {rupees(row.overdue)} late, oldest by {days(row.oldestOverdueDays)}
              </span>
            ) : (
              "Nothing late"
            )}
          </dd>
        </div>
        <div>
          <dt>{w.billed} this year</dt>
          <dd>{rupees(row.billedFY)}</dd>
        </div>
        <div>
          <dt>{w.settled} this year</dt>
          <dd>{rupees(row.settledFY)}</dd>
          <dd className="note">{row.lastSettled ? `Last on ${shortDate(row.lastSettled)}` : "Nothing yet"}</dd>
        </div>
        <div>
          <dt>Open bills</dt>
          <dd>{bills.length}</dd>
          <dd className="note">
            {row.billsEstimated
              ? "Worked out, no bill-wise details in Tally"
              : row.unmatched !== 0
                ? `${rupees(row.unmatched)} not linked to a bill in Tally`
                : "All linked to bills in Tally"}
          </dd>
        </div>
      </dl>

      <section className="block">
        <h2>Open bills</h2>
        <p className="sub">{isCustomer ? "Invoices not yet fully paid" : "Bills not yet fully paid"}</p>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Bill</th>
                <th className="optional">Date</th>
                <th className="optional">Due</th>
                <th>Status</th>
                <th className="r">Pending</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => (
                <tr key={`${b.ref}-${b.date}`}>
                  <td className="mono">{b.ref}</td>
                  <td className="muted optional">{shortDate(b.date)}</td>
                  <td className="muted optional">{shortDate(b.due_date)}</td>
                  <td>
                    <DueStatus overdueDays={b.overdueDays} dueIn={b.dueIn} />
                  </td>
                  <td className="r strong">{rupees(b.pending)}</td>
                </tr>
              ))}
              {bills.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty">
                    No open bills.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {reminder && (
        <PaymentReminder
          initialSubject={reminder.subject}
          initialBody={reminder.body}
          phone={contact.phone}
          email={contact.email}
        />
      )}

      <section className="block">
        <h2>Statement</h2>
        <p className="sub">Every entry from Tally, newest first</p>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th>Entry</th>
                <th className="optional">Narration</th>
                <th className="r">{w.up}</th>
                <th className="r">{w.down}</th>
                <th className="r">Balance</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={`${l.number}-${i}`}>
                  <td className="muted">{shortDate(l.date)}</td>
                  <td className="entry">
                    {l.type} <span className="mono faint">{l.number}</span>
                  </td>
                  <td className="muted wrap optional">{l.narration}</td>
                  <td className="r">{l.raises ? rupees(l.raises) : ""}</td>
                  <td className="r">{l.settles ? rupees(l.settles) : ""}</td>
                  <td className="r">{rupees(l.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Opening balance</td>
                <td className="optional" />
                <td colSpan={3} className="r">{rupees(opening)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </>
  );
}
