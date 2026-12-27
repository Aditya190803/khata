import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { buildCostCentreReport, hasCostCentres } from "@/lib/cost-centres";
import { rupees, shortDate } from "@/lib/format";
import { loadBooks } from "@/lib/store";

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
            What each {w.costCentre} earned after {w.supplier} bills, {report.fyLabel} up to {shortDate(report.asOf)}
          </p>
        </div>
        <PrintButton />
      </header>

      <dl className="figures three">
        <div>
          <dt>Sales</dt>
          <dd>{rupees(report.totals.revenue)}</dd>
          <dd className="note">Before GST</dd>
        </div>
        <div>
          <dt>{w.Supplier} costs</dt>
          <dd>{rupees(report.totals.cost)}</dd>
          <dd className="note">Before GST and TDS</dd>
        </div>
        <div>
          <dt>Left over</dt>
          <dd>{rupees(report.totals.profit)}</dd>
          <dd className="note">
            {report.totals.marginPct !== null ? `${report.totals.marginPct}% of sales` : "No sales yet"}
          </dd>
        </div>
      </dl>

      <section className="block">
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>{w.CostCentre}</th>
                <th className="r">Sales</th>
                <th className="r optional">Costs</th>
                <th className="r">Left over</th>
                <th className="r">Of sales</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.name}>
                  <td className="name strong">{row.name}</td>
                  <td className="r">{rupees(row.revenue)}</td>
                  <td className="r optional">{rupees(row.cost)}</td>
                  <td className="r strong">{rupees(row.profit)}</td>
                  <td className="r muted">{row.marginPct !== null ? `${row.marginPct}%` : "-"}</td>
                </tr>
              ))}
              {hasUnallocated && (
                <tr>
                  <td className="name muted">No {w.costCentre} set in Tally</td>
                  <td className="r muted">{rupees(report.unallocated.revenue)}</td>
                  <td className="r muted optional">{rupees(report.unallocated.cost)}</td>
                  <td className="r muted">{rupees(report.unallocated.profit)}</td>
                  <td className="r muted">-</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="r">{rupees(report.totals.revenue)}</td>
                <td className="r optional">{rupees(report.totals.cost)}</td>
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
