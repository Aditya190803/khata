"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { PartyRow } from "@/lib/analytics";
import { compact, rupees, shortDate, slug } from "@/lib/format";
import { CheckIcon, SortIcon } from "./icons";
import { LateChip } from "./Status";

type Key = "name" | "billedFY" | "settledFY" | "outstanding" | "overdue" | "lastSettled";
type Filter = "all" | "open" | "late";

const DAY = 86400000;

export function PartyTable({ rows, kind, asOf }: { rows: PartyRow[]; kind: "client" | "influencer"; asOf: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const [sort, setSort] = useState<{ key: Key; dir: "asc" | "desc" }>({ key: "outstanding", dir: "desc" });

  const words =
    kind === "client"
      ? { who: "Client", billed: "Invoiced", settled: "Received", open: "Outstanding", last: "Last payment" }
      : { who: "Influencer", billed: "Billed to you", settled: "Paid", open: "To pay", last: "Last paid" };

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

  const maxOpen = Math.max(...rows.map((r) => r.outstanding), 1);
  const total = (k: Key) => shown.reduce((s, r) => s + (r[k] as number), 0);

  const head = (key: Key, label: string, right = true) => {
    const on = sort.key === key;
    return (
      <th className={right ? "r" : undefined} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
        <button
          onClick={() =>
            setSort(on ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" })
          }
        >
          {label} <SortIcon dir={on ? sort.dir : null} />
        </button>
      </th>
    );
  };

  return (
    <div className="card">
      <div className="toolbar">
        <input
          className="search"
          type="search"
          placeholder={`Search ${kind === "client" ? "clients" : "influencers"}`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search"
        />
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
              {head("name", words.who, false)}
              {head("billedFY", `${words.billed} (FY)`)}
              {head("settledFY", `${words.settled} (FY)`)}
              {head("outstanding", words.open)}
              {head("overdue", "Status", false)}
              {head("lastSettled", words.last)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const dueIn = r.nextDue ? Math.round((Date.parse(r.nextDue) - Date.parse(asOf)) / DAY) : null;
              return (
                <tr key={r.name} className="clickable" onClick={() => router.push(`/party/${slug(r.name)}`)}>
                  <td>
                    <div className="party-cell">
                      <Link href={`/party/${slug(r.name)}`} onClick={(e) => e.stopPropagation()}>
                        {r.name}
                      </Link>
                      <span className="faint" style={{ fontSize: 12 }}>
                        {r.openBills} open {r.openBills === 1 ? "bill" : "bills"}
                        {r.unmatched !== 0 && ` · ${compact(r.unmatched)} not linked to a bill`}
                      </span>
                    </div>
                  </td>
                  <td className="r">{rupees(r.billedFY)}</td>
                  <td className="r">{rupees(r.settledFY)}</td>
                  <td className="r">
                    <strong style={{ fontWeight: 600 }}>{rupees(r.outstanding)}</strong>
                    <div className="inline-bar" aria-hidden>
                      <span
                        style={{
                          width: `${Math.max(0, (r.outstanding / maxOpen) * 100)}%`,
                          background: kind === "client" ? "var(--in)" : "var(--out)",
                        }}
                      />
                    </div>
                  </td>
                  <td>
                    {r.outstanding < -0.5 ? (
                      <span className="chip">In advance</span>
                    ) : r.outstanding <= 0.5 ? (
                      <span className="chip good">
                        <CheckIcon /> Settled
                      </span>
                    ) : r.overdue > 0 ? (
                      <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                        <LateChip overdueDays={r.oldestOverdueDays} />
                        <span className="muted num">{compact(r.overdue)} late</span>
                      </span>
                    ) : (
                      <LateChip overdueDays={0} dueIn={dueIn} />
                    )}
                  </td>
                  <td className="r muted">{shortDate(r.lastSettled)}</td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="empty">
                  Nothing matches.
                </td>
              </tr>
            )}
          </tbody>
          {shown.length > 1 && (
            <tfoot>
              <tr>
                <td>{shown.length} shown</td>
                <td className="r">{rupees(total("billedFY"))}</td>
                <td className="r">{rupees(total("settledFY"))}</td>
                <td className="r">{rupees(total("outstanding"))}</td>
                <td className="num">{total("overdue") > 0 ? `${rupees(total("overdue"))} late` : ""}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
