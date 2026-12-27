import type { Metadata } from "next";
import { currentRole } from "@/lib/auth";
import { listHistory, MAX_HISTORY_DAYS } from "@/lib/history";
import { canManage } from "@/lib/session";
import { HistoryList } from "./HistoryList";

export const metadata: Metadata = { title: "History, Khata" };
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const [{ entries, undo }, role] = await Promise.all([listHistory(), currentRole()]);
  const isOwner = canManage(role);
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
        {isOwner
          ? "Restoring a copy replaces what the dashboard shows now. You can undo a restore from this page, and the next sync from Tally will replace the restored copy."
          : "You are signed in as an accountant. Only the owner can restore a past copy."}
      </p>

      <HistoryList entries={entries} undo={undo} canRestore={isOwner} />
    </>
  );
}
