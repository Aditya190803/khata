import { compact, rupees } from "@/lib/format";
import type { Bucket } from "@/lib/analytics";

/**
 * One whole split into parts (tall segmented bar). Each block prints its share
 * when it has room; the legend names the parts and gives the amounts.
 */
export function SegmentedBar({ buckets, label }: { buckets: Bucket[]; label: string }) {
  const total = buckets.reduce((s, b) => s + b.amount, 0);
  const shown = buckets.filter((b) => b.amount > 0);
  const summary = buckets
    .map((b) => `${b.label}: ${rupees(b.amount)} (${total ? Math.round((b.amount / total) * 100) : 0}%)`)
    .join("; ");
  return (
    <div>
      <div className="segbar" role="img" aria-label={`${label}. ${summary}`}>
        {total === 0 && <div className="seg" style={{ flex: 1, background: "var(--grid)" }} />}
        {shown.map((b) => {
          const share = b.amount / total;
          return (
            <div
              key={b.key}
              className="seg"
              tabIndex={0}
              title={`${b.label}: ${rupees(b.amount)} · ${b.count} ${b.count === 1 ? "bill" : "bills"}`}
              style={{
                flexGrow: b.amount,
                flexBasis: 0,
                background: `var(--late-${b.tone})`,
                color: b.tone === 0 ? "var(--late-ink-0)" : "var(--late-ink)",
              }}
            >
              {share >= 0.11 ? `${Math.round(share * 100)}%` : ""}
            </div>
          );
        })}
      </div>
      <ul className="seg-legend">
        {buckets.map((b) => (
          <li key={b.key}>
            <span className="swatch" style={{ background: `var(--late-${b.tone})` }} />
            <span>{b.label}</span>
            <span className="count">
              {b.count} {b.count === 1 ? "bill" : "bills"}
            </span>
            <strong className="num" style={{ fontWeight: 600, minWidth: 64, textAlign: "right" }}>
              {compact(b.amount)}
            </strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
