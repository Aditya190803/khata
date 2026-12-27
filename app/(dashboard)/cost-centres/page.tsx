import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { buildCostCentreReport, hasCostCentres } from "@/lib/cost-centres";
import { rupees, shortDate } from "@/lib/format";
import { loadBooks } from "@/lib/store";
import { indefinite } from "@/lib/words";

export const dynamic = "force-dynamic";

export default async function CostCentresPage() {
  const books = await loadBooks();
  if (!hasCostCentres(books)) notFound();

  const report = buildCostCentreReport(books);
  const w = report.words;
  const hasUnallocated =
    Math.abs(report.unallocated.revenue) > 0.5 || Math.abs(report.unallocated.cost) > 0.5;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{w.CostCentres}</h1>
          <p className="sub">
            Profit by Tally cost centre, {report.fyLabel}, as of {shortDate(report.asOf)}.
          </p>
        </div>
        <PrintButton />
      </header>

      <dl className="figures">
        <div>
          <dt>{w.Customer} billing</dt>
          <dd>{rupees(report.totals.revenue)}</dd>
          {Math.abs(report.unallocated.revenue) > 0.5 && (
            <dd className="note">
              {rupees(report.unallocated.revenue)} not assigned to {indefinite(w.costCentre)}
            </dd>
          )}
        </div>
        <div>
          <dt>{w.Supplier} cost</dt>
          <dd>{rupees(report.totals.cost)}</dd>
          {Math.abs(report.unallocated.cost) > 0.5 && (
            <dd className="note">
              {rupees(report.unallocated.cost)} not assigned to {indefinite(w.costCentre)}
            </dd>
          )}
        </div>
        <div>
          <dt>Profit</dt>
          <dd className={report.totals.profit < 0 ? "late" : undefined}>{rupees(report.totals.profit)}</dd>
          <dd className="note">
            {report.totals.marginPct !== null ? `${report.totals.marginPct}% margin` : "No billing yet"}
          </dd>
        </div>
        <div>
          <dt>{w.CostCentres}</dt>
          <dd>{report.rows.length}</dd>
          <dd className="note">From Tally cost centres</dd>
        </div>
      </dl>

      <section className="block">
        <h2>Profit per {w.costCentre}</h2>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>{w.CostCentre}</th>
                <th className="r">{w.Customer} billing</th>
                <th className="r">{w.Supplier} cost</th>
                <th className="r">Profit</th>
                <th className="r">Margin</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.name}>
                  <td className="name strong">{row.name}</td>
                  <td className="r">{rupees(row.revenue)}</td>
                  <td className="r">{rupees(row.cost)}</td>
                  <td className={row.profit < 0 ? "r strong late" : "r strong"}>{rupees(row.profit)}</td>
                  <td className="r muted">{row.marginPct !== null ? `${row.marginPct}%` : "-"}</td>
                </tr>
              ))}
              {hasUnallocated && (
                <tr>
                  <td className="name muted">Unallocated (no cost centre in Tally)</td>
                  <td className="r muted">{rupees(report.unallocated.revenue)}</td>
                  <td className="r muted">{rupees(report.unallocated.cost)}</td>
                  <td className="r muted">{rupees(report.unallocated.profit)}</td>
                  <td className="r muted">-</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="r">{rupees(report.totals.revenue)}</td>
                <td className="r">{rupees(report.totals.cost)}</td>
                <td className="r">{rupees(report.totals.profit)}</td>
                <td className="r">{report.totals.marginPct !== null ? `${report.totals.marginPct}%` : "-"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </>
  );
}
