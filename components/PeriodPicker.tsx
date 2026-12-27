"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { periodQueryString, type PeriodPreset, type PeriodSelection } from "@/lib/period";

const PRESETS: { value: PeriodPreset; label: string }[] = [
  { value: "month", label: "This month" },
  { value: "last-month", label: "Last month" },
  { value: "quarter", label: "This quarter" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Dates" },
];

export function PeriodPicker({ period }: { period: PeriodSelection }) {
  const router = useRouter();
  const pathname = usePathname();
  const [showCustom, setShowCustom] = useState(period.preset === "custom");
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);

  const selectPreset = (preset: PeriodPreset) => {
    if (preset === "custom") {
      setShowCustom(true);
      return;
    }
    setShowCustom(false);
    router.push(`${pathname}${periodQueryString({ preset, from, to })}`, { scroll: false });
  };

  const applyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!from || !to || from > to) return;
    router.push(`${pathname}${periodQueryString({ preset: "custom", from, to })}`, { scroll: false });
  };

  return (
    <div className="picker no-print">
      <div className="seg-control" role="group" aria-label="Period">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={p.value === "custom" ? showCustom || period.preset === "custom" : !showCustom && period.preset === p.value}
            onClick={() => selectPreset(p.value)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {showCustom && (
        <form onSubmit={applyCustom} className="dates">
          <label>
            From
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label>
            To
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
          </label>
          <button type="submit" className="button small">
            Apply
          </button>
        </form>
      )}
    </div>
  );
}
