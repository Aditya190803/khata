"use client";

import { useEffect, useRef, useState } from "react";
import type { MonthPoint } from "@/lib/analytics";
import { compact, monthLabel, rupees } from "@/lib/format";
import { defaultGeneralWords, type Words } from "@/lib/words";

const HEIGHT = 270;
const PAD = { top: 12, right: 8, bottom: 26, left: 52 };
const BAR = 16;

function niceMax(v: number) {
  if (v <= 0) return 100000;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => f <= s) ?? 10;
  return step * exp;
}

/** Column with a 4px rounded top and a square foot on the baseline. */
function column(x: number, y: number, w: number, h: number) {
  if (h <= 0) return "";
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function CashFlowChart({
  months,
  year,
  words = defaultGeneralWords,
}: {
  months: MonthPoint[];
  year: string;
  words?: Words;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(320, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = niceMax(Math.max(...months.map((m) => Math.max(m.received, m.paid)), 1));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / months.length;
  const barW = Math.min(BAR, (band - 14) / 2);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const active = hover !== null ? months[hover] : null;

  return (
    <div>
      <div className="legend">
        <span>
          <i className="swatch" style={{ background: "var(--in)" }} /> Received from {words.customers}
        </span>
        <span>
          <i className="swatch" style={{ background: "var(--out)" }} /> Paid to {words.suppliers}
        </span>
      </div>
      <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={`Money received from ${words.customers} and paid to ${words.suppliers} each month, ${year}`}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
                stroke={t === 0 ? "var(--ink-3)" : "var(--line)"}
                strokeWidth={1}
                shapeRendering="crispEdges"
              />
              <text x={PAD.left - 10} y={y(t) + 4} textAnchor="end">
                {t === 0 ? "0" : compact(t)}
              </text>
            </g>
          ))}
          {months.map((m, i) => {
            const cx = PAD.left + band * i + band / 2;
            const dim = hover !== null && hover !== i;
            return (
              <g key={m.key} opacity={dim ? 0.45 : 1} style={{ transition: "opacity 120ms" }}>
                <path d={column(cx - barW - 1, y(m.received), barW, y(0) - y(m.received))} fill="var(--in)" />
                <path d={column(cx + 1, y(m.paid), barW, y(0) - y(m.paid))} fill="var(--out)" />
                <text x={cx} y={HEIGHT - 6} textAnchor="middle">
                  {monthLabel(m.key)}
                </text>
                <rect
                  x={PAD.left + band * i}
                  y={PAD.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  tabIndex={0}
                  aria-label={`${monthLabel(m.key)}: received ${rupees(m.received)}, paid to ${words.suppliers} ${rupees(m.paid)}`}
                />
              </g>
            );
          })}
        </svg>
        {active && hover !== null && (
          <div
            className="tooltip"
            style={{
              left: Math.min(Math.max(PAD.left + band * hover + band / 2, 126), width - 126),
              top: y(Math.max(active.received, active.paid)),
            }}
          >
            <div className="tooltip-title">
              {monthLabel(active.key)} {active.key.slice(0, 4)}
            </div>
            <div className="tooltip-row">
              <span>
                <i className="swatch" style={{ background: "var(--in)", marginRight: 6 }} />
                Received
              </span>
              <strong>{rupees(active.received)}</strong>
            </div>
            <div className="tooltip-row">
              <span>
                <i className="swatch" style={{ background: "var(--out)", marginRight: 6 }} />
                Paid to {words.suppliers}
              </span>
              <strong>{rupees(active.paid)}</strong>
            </div>
            <div className="tooltip-row" style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
              <span>Invoiced to {words.customers}</span>
              <strong>{rupees(active.invoiced)}</strong>
            </div>
          </div>
        )}
      </div>
      <details className="table-toggle">
        <summary>View as table</summary>
        <div className="table-scroll" style={{ marginTop: 10 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Month</th>
                <th className="r">Invoiced</th>
                <th className="r">Received</th>
                <th className="r">Paid to {words.suppliers}</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.key}>
                  <td>
                    {monthLabel(m.key)} {m.key.slice(0, 4)}
                  </td>
                  <td className="r">{rupees(m.invoiced)}</td>
                  <td className="r">{rupees(m.received)}</td>
                  <td className="r">{rupees(m.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
