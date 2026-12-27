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
            The last copy of each day is kept for {MAX_HISTORY_DAYS} days.{" "}
            {isOwner
              ? "Restoring one shows it on the dashboard until the next sync from Tally."
              : "Only the owner can restore one."}
          </p>
        </div>
      </header>

      <HistoryList entries={entries} undo={undo} canRestore={isOwner} />
    </>
  );
}
