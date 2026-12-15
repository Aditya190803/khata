import { days } from "@/lib/format";
import { AlertIcon, CheckIcon, ClockIcon } from "./icons";

/** Status always pairs its colour with an icon and words. */
export function LateChip({ overdueDays, dueIn }: { overdueDays: number; dueIn?: number | null }) {
  if (overdueDays > 0)
    return (
      <span className="chip critical">
        <AlertIcon /> {days(overdueDays)} late
      </span>
    );
  if (dueIn !== undefined && dueIn !== null && dueIn <= 7)
    return (
      <span className="chip warning">
        <ClockIcon /> {dueIn === 0 ? "Due today" : `Due in ${days(dueIn)}`}
      </span>
    );
  if (dueIn !== undefined && dueIn !== null)
    return (
      <span className="chip neutral">
        <ClockIcon /> Due in {days(dueIn)}
      </span>
    );
  return (
    <span className="chip good">
      <CheckIcon /> On time
    </span>
  );
}

/** A plain "Late" or "Overdue" flag for totals, where no single day count applies. */
export function FlagChip({ label, tone = "critical" }: { label: string; tone?: "critical" | "warning" }) {
  return (
    <span className={`chip ${tone}`}>
      {tone === "critical" ? <AlertIcon /> : <ClockIcon />} {label}
    </span>
  );
}
