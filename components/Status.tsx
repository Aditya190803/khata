import { Check } from "runeicons-react/icons/Check";
import { Clock } from "runeicons-react/icons/Clock";
import { ClockAlert } from "runeicons-react/icons/ClockAlert";
import { days } from "@/lib/format";

/** Red is used for late money and nothing else, always with an icon and words. */
export function DueStatus({ overdueDays, dueIn }: { overdueDays: number; dueIn?: number | null }) {
  if (overdueDays > 0)
    return (
      <span className="status late">
        <ClockAlert size={15} /> {days(overdueDays)} late
      </span>
    );
  if (dueIn !== undefined && dueIn !== null)
    return (
      <span className={dueIn <= 7 ? "status soon" : "status"}>
        <Clock size={15} /> {dueIn === 0 ? "Due today" : `Due in ${days(dueIn)}`}
      </span>
    );
  return <span className="status">No due date</span>;
}

export function Settled({ advance = false }: { advance?: boolean }) {
  return (
    <span className="status">
      <Check size={15} /> {advance ? "Paid in advance" : "Settled"}
    </span>
  );
}
