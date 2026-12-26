import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "@/components/icons";
import { LateChip } from "@/components/Status";
import { partyDetail } from "@/lib/analytics";
import { rupees, shortDate } from "@/lib/format";
import { loadBooks } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Party({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const detail = partyDetail(await loadBooks(), decodeURIComponent(name));
  if (!detail) notFound();
  const { row, bills, lines, opening, report } = detail;
  const isClient = row.kind === "client";
  const w = isClient
    ? { back: "/clients", backLabel: "Clients", open: "Still to receive", billed: "Invoiced", settled: "Received", up: "Invoice", down: "Received" }
    : { back: "/influencers", backLabel: "Influencers", open: "Still to pay", billed: "Billed to you", settled: "Paid", up: "Bill", down: "Paid" };

  return (
    <>
      <Link href={w.back} className="back">
        <ChevronLeft /> {w.backLabel}
      </Link>
      <div className="page-head">
        <div>
          <p className="eyebrow">{isClient ? "Client" : "Influencer"}</p>
          <h1>{row.name}</h1>
        </div>
      </div>

      <section className="grid grid-kpi" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
        <div className="card">
          <p className="tile-label">{w.open}</p>
          <p className="tile-value">{rupees(row.outstanding)}</p>
          <p className="tile-foot">
            {row.overdue > 0 ? (
              <>
                <LateChip overdueDays={row.oldestOverdueDays} /> {rupees(row.overdue)} late
              </>
            ) : (
              "Nothing late"
            )}
          </p>
        </div>
        <div className="card">
          <p className="tile-label">{w.billed} this year</p>
          <p className="tile-value">{rupees(row.billedFY)}</p>
          <p className="tile-foot">{report.fyLabel}</p>
        </div>
        <div className="card">
          <p className="tile-label">{w.settled} this year</p>
          <p className="tile-value">{rupees(row.settledFY)}</p>
          <p className="tile-foot">Last on {shortDate(row.lastSettled)}</p>
        </div>
        <div className="card">
          <p className="tile-label">Open bills</p>
          <p className="tile-value">{bills.length}</p>
          <p className="tile-foot">
            {row.billsEstimated ? "Worked out, no bill-wise details in Tally" : row.unmatched !== 0 ? `${rupees(row.unmatched)} not linked to a bill in Tally` : "All linked to bills in Tally"}
          </p>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2>Open bills</h2>
            <p>{isClient ? "Invoices not yet fully paid" : "Bills not yet fully paid"}</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Bill</th>
                <th>Date</th>
                <th>Due</th>
                <th>Status</th>
                <th className="r">Pending</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => (
                <tr key={`${b.ref}-${b.date}`}>
                  <td className="mono">{b.ref}</td>
                  <td className="muted">{shortDate(b.date)}</td>
                  <td className="muted">{shortDate(b.due_date)}</td>
                  <td>
                    <LateChip overdueDays={b.overdueDays} dueIn={b.dueIn} />
                  </td>
                  <td className="r">{rupees(b.pending)}</td>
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

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2>Statement</h2>
            <p>Every entry from Tally, newest first</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th>Entry</th>
                <th>Narration</th>
                <th className="r">{w.up}</th>
                <th className="r">{w.down}</th>
                <th className="r">Balance</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={`${l.number}-${i}`}>
                  <td className="muted">{shortDate(l.date)}</td>
                  <td>
                    {l.type} <span className="mono faint">{l.number}</span>
                  </td>
                  <td className="muted" style={{ whiteSpace: "normal", minWidth: 200 }}>
                    {l.narration}
                  </td>
                  <td className="r">{l.raises ? rupees(l.raises) : ""}</td>
                  <td className="r">{l.settles ? rupees(l.settles) : ""}</td>
                  <td className="r">{rupees(l.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>Opening balance</td>
                <td className="r">{rupees(opening)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </>
  );
}
