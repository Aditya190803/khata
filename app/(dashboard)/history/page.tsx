import type { Metadata } from "next";
import { listHistory, MAX_HISTORY_DAYS } from "@/lib/history";
import { HistoryList } from "./HistoryList";

export const metadata: Metadata = { title: "History, Khata" };
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const { entries, undo } = await listHistory();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>History</h1>
          <p className="sub">
            One copy of the books is kept per day for the last {MAX_HISTORY_DAYS} days.
          </p>
        </div>
      </header>

      <p className="notice" role="note">
        Restoring a copy replaces what the dashboard shows now. You can undo a restore from this page, and the next
        sync from Tally will replace the restored copy.
      </p>

      <HistoryList entries={entries} undo={undo} />
    </>
  );
}
