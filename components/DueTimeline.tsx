import type { DueSlot } from "@/lib/analytics";
import { compact, rupees } from "@/lib/format";
import { defaultGeneralWords, type Words } from "@/lib/words";

const bills = (n: number) => `${n} ${n === 1 ? "bill" : "bills"}`;

/**
 * Open bills by when they fall due. Money coming in and money going out are two separate
 * rows of bars over the same dates and on the same scale. Every bar carries its amount, so there is no axis.
 */
export function DueTimeline({ slots, words = defaultGeneralWords }: { slots: DueSlot[]; words?: Words }) {
  const rows = [
    { name: "To receive", who: `from ${words.customers}`, bar: "in", cells: slots.map((s) => ({ amount: s.receive, count: s.receiveCount })) },
    { name: "To pay", who: words.suppliers, bar: "out", cells: slots.map((s) => ({ amount: s.pay, count: s.payCount })) },
  ];
  const max = Math.max(...rows.flatMap((r) => r.cells.map((c) => c.amount)), 1);
  const lateCount = slots.filter((s) => s.late).length;

  return (
    <div className="due" role="table" aria-label="Open bills by due date">
      <div className="due-row due-groups" aria-hidden>
        <span />
        <span style={{ gridColumn: `span ${lateCount}` }}>Late by</span>
        <span style={{ gridColumn: `span ${slots.length - lateCount}` }}>Due within</span>
      </div>
      <div className="due-row due-labels" role="row">
        <span role="columnheader" className="due-side">
          <span className="sr">Direction</span>
        </span>
        {slots.map((s) => (
          <span key={s.key} role="columnheader" className="due-label">
            <span className="sr">{s.late ? "Late by " : s.key === "later" ? "Due " : "Due within "}</span>
            {s.label}
          </span>
        ))}
      </div>
      {rows.map((r) => {
        const peak = Math.max(...r.cells.map((c) => c.amount)) / max;
        return (
          <div key={r.name} className="due-row due-band" role="row" style={{ minHeight: `calc(var(--unit) * ${peak} + 46px)` }}>
            <span role="rowheader" className="due-side">
              <span>
                <strong>{r.name}</strong> <span>{r.who}</span>
              </span>
              <span className="due-total">{rupees(r.cells.reduce((sum, c) => sum + c.amount, 0))}</span>
            </span>
            {r.cells.map((c, i) => (
              <span key={slots[i].key} role="cell" className="due-cell" title={`${rupees(c.amount)}, ${bills(c.count)}`}>
                <span className={c.amount ? "due-amount" : "due-amount none"}>{c.amount ? compact(c.amount) : "0"}</span>
                {c.amount > 0 && (
                  <i
                    className={slots[i].late ? "bar late" : `bar ${r.bar}`}
                    style={{ height: `max(2px, calc(var(--unit) * ${c.amount / max}))` }}
                  />
                )}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}
