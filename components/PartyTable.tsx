"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDown } from "runeicons-react/icons/ArrowDown";
import { ArrowUp } from "runeicons-react/icons/ArrowUp";
import { Search } from "runeicons-react/icons/Search";
import type { PartyKind, PartyRow } from "@/lib/analytics";
import { compact, rupees, shortDate, slug } from "@/lib/format";
import { defaultGeneralWords, type Words } from "@/lib/words";
import { DueStatus, Settled } from "./Status";

type Key = "name" | "billedFY" | "settledFY" | "outstanding" | "overdue" | "lastSettled";
type Filter = "all" | "open" | "late";

const DAY = 86400000;

export function PartyTable({
  rows,
  kind,
  asOf,
  words = defaultGeneralWords,
}: {
  rows: PartyRow[];
  kind: PartyKind;
  asOf: string;
  words?: Words;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [sort, setSort] = useState<{ key: Key; dir: "asc" | "desc" }>({ key: "outstanding", dir: "desc" });

  const labels =
    kind === "customer"
      ? { who: words.Customer, search: words.customers, billed: "Invoiced", settled: "Received", open: "Outstanding", last: "Last payment" }
      : { who: words.Supplier, search: words.suppliers, billed: "Billed to you", settled: "Paid", open: "To pay", last: "Last paid" };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q)) return false;
      if (filter === "open") return Math.abs(r.outstanding) > 0.5;
      if (filter === "late") return r.overdue > 0;
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      const x = a[sort.key] ?? "";
      const y = b[sort.key] ?? "";
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [rows, query, filter, sort]);

  const total = (k: Key) => shown.reduce((s, r) => s + (r[k] as number), 0);

  const head = (key: Key, label: string, className = "r") => {
    const on = sort.key === key;
    return (
      <th className={className} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
        <button
          onClick={() =>
            setSort(on ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" })
          }
        >
          {label}
          {on && (sort.dir === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
        </button>
      </th>
    );
  };

  return (
    <section>
      <div className="toolbar">
        <label className="search">
          <Search size={16} />
          <span className="sr">Search by name</span>
          <input
            type="search"
            placeholder={`Search ${labels.search}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="seg-control" role="group" aria-label="Show">
          {(
            [
              ["open", "With a balance"],
              ["late", "Late only"],
              ["all", "All"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="table-scroll">
        <table className="data">
          <thead>
            <tr>
              {head("name", labels.who, "")}
              {head("billedFY", `${labels.billed} (FY)`, "r optional")}
              {head("settledFY", `${labels.settled} (FY)`, "r optional")}
              {head("outstanding", labels.open)}
              {head("overdue", "Late", "r optional")}
              <th>Oldest open bill</th>
              {head("lastSettled", labels.last, "r optional")}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const dueIn = r.nextDue ? Math.round((Date.parse(r.nextDue) - Date.parse(asOf)) / DAY) : null;
              return (
                <tr key={r.name} className="clickable" onClick={() => router.push(`/party/${slug(r.name)}`)}>
                  <td className="name">
                    <Link href={`/party/${slug(r.name)}`} onClick={(e) => e.stopPropagation()}>
                      {r.name}
                    </Link>
                    <span className="under">
                      {r.openBills} open {r.openBills === 1 ? "bill" : "bills"}
                      {r.unmatched !== 0 && `, ${compact(r.unmatched)} not linked to a bill`}
                    </span>
                  </td>
                  <td className="r optional">{rupees(r.billedFY)}</td>
                  <td className="r optional">{rupees(r.settledFY)}</td>
                  <td className="r strong">{rupees(r.outstanding)}</td>
                  <td className={r.overdue > 0 ? "r optional late" : "r optional muted"}>{r.overdue > 0 ? rupees(r.overdue) : "-"}</td>
                  <td>
                    {r.outstanding <= 0.5 ? (
                      <Settled advance={r.outstanding < -0.5} />
                    ) : (
                      <DueStatus overdueDays={r.overdue > 0 ? r.oldestOverdueDays : 0} dueIn={dueIn} />
                    )}
                  </td>
                  <td className="r optional muted">{shortDate(r.lastSettled)}</td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="empty">
                  No one matches. Try All, or a different name.
                </td>
              </tr>
            )}
          </tbody>
          {shown.length > 1 && (
            <tfoot>
              <tr>
                <td>{shown.length} shown</td>
                <td className="r optional">{rupees(total("billedFY"))}</td>
                <td className="r optional">{rupees(total("settledFY"))}</td>
                <td className="r">{rupees(total("outstanding"))}</td>
                <td className="r optional">{rupees(total("overdue"))}</td>
                <td />
                <td className="optional" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}
