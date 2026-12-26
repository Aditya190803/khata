import type { DueSlot } from "@/lib/analytics";
import { compact, rupees } from "@/lib/format";

const bills = (n: number) => `${n} ${n === 1 ? "bill" : "bills"}`;

/**
 * Open bills on one time line: money coming in stands above the line, money going
 * out hangs below it, on the same scale. Every bar carries its amount, so there is no axis.
 */
export function DueTimeline({ slots }: { slots: DueSlot[] }) {
  const max = Math.max(...slots.flatMap((s) => [s.receive, s.pay]), 1);
  const peakIn = Math.max(...slots.map((s) => s.receive)) / max;
  const peakOut = Math.max(...slots.map((s) => s.pay)) / max;
  const height = (v: number) => (v > 0 ? `max(2px, calc(var(--unit) * ${v / max}))` : "0px");
  const lateCount = slots.filter((s) => s.late).length;

  return (
    <div className="due" role="table" aria-label="Open bills by due date">
      <div className="due-row due-groups" aria-hidden>
        <span />
        <span style={{ gridColumn: `span ${lateCount}` }}>Late by</span>
        <span style={{ gridColumn: `span ${slots.length - lateCount}` }}>Due within</span>
      </div>
      <div className="due-row" role="row">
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
      <div className="due-row due-in" role="row" style={{ minHeight: `calc(var(--unit) * ${peakIn} + 26px)` }}>
        <span role="rowheader" className="due-side">
          To receive
        </span>
        {slots.map((s) => (
          <span key={s.key} role="cell" className="due-cell" title={`${rupees(s.receive)}, ${bills(s.receiveCount)}`}>
            <span className={s.receive ? "due-amount" : "due-amount none"}>{s.receive ? compact(s.receive) : "0"}</span>
            <i className={s.late ? "bar late" : "bar in"} style={{ height: height(s.receive) }} />
          </span>
        ))}
      </div>
      <div className="due-row due-out" role="row" style={{ minHeight: `calc(var(--unit) * ${peakOut} + 26px)` }}>
        <span role="rowheader" className="due-side">
          To pay
        </span>
        {slots.map((s) => (
          <span key={s.key} role="cell" className="due-cell" title={`${rupees(s.pay)}, ${bills(s.payCount)}`}>
            <i className={s.late ? "bar late" : "bar out"} style={{ height: height(s.pay) }} />
            <span className={s.pay ? "due-amount" : "due-amount none"}>{s.pay ? compact(s.pay) : "0"}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
