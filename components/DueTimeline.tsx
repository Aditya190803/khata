import type { DueSlot } from "@/lib/analytics";
import { rupees } from "@/lib/format";
import { defaultGeneralWords, type Words } from "@/lib/words";

function Money({ amount, count, max, tone }: { amount: number; count: number; max: number; tone: string }) {
  if (!amount) return <td className="none">-</td>;
  return (
    <td title={`${count} ${count === 1 ? "bill" : "bills"}`}>
      <span className="due-money">
        <span className="due-amount">{rupees(amount)}</span>
        <span className="due-track" aria-hidden>
          <i className={`bar ${tone}`} style={{ width: `max(3px, ${(amount / max) * 100}%)` }} />
        </span>
      </span>
    </td>
  );
}

/**
 * Open bills by when they fall due: one row per stretch of time, with money coming in and money
 * going out in columns of their own. All bars share one scale, so the two columns can be compared.
 */
export function DueTimeline({ slots, words = defaultGeneralWords }: { slots: DueSlot[]; words?: Words }) {
  const max = Math.max(...slots.flatMap((s) => [s.receive, s.pay]), 1);
  const total = (key: "receive" | "pay") => rupees(slots.reduce((sum, s) => sum + s[key], 0));

  return (
    <table className="due">
      <caption className="sr">Open bills by due date</caption>
      <thead>
        <tr>
          <td />
          <th scope="col">
            To receive <span>from {words.customers}</span>
          </th>
          <th scope="col">
            To pay <span>{words.suppliers}</span>
          </th>
        </tr>
      </thead>
      {[slots.filter((s) => s.late), slots.filter((s) => !s.late)].map((group, i) => (
        <tbody key={i}>
          {group.map((s) => (
            <tr key={s.key} className={s.late ? "late" : undefined}>
              <th scope="row">{s.label}</th>
              <Money amount={s.receive} count={s.receiveCount} max={max} tone={s.late ? "late" : "in"} />
              <Money amount={s.pay} count={s.payCount} max={max} tone={s.late ? "late" : "out"} />
            </tr>
          ))}
        </tbody>
      ))}
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          <td>{total("receive")}</td>
          <td>{total("pay")}</td>
        </tr>
      </tfoot>
    </table>
  );
}
