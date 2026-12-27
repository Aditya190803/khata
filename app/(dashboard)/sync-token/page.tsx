import type { Metadata } from "next";
import { currentRole } from "@/lib/auth";
import { canManage } from "@/lib/session";
import { getSyncTokenStatus } from "@/lib/sync-token";
import { SyncTokenPanel } from "./SyncTokenPanel";

export const metadata: Metadata = { title: "Sync token, Khata" };
export const dynamic = "force-dynamic";

export default async function SyncTokenPage() {
  const role = await currentRole();
  if (!canManage(role)) {
    return (
      <>
        <header className="page-head">
          <div>
            <h1>Sync token</h1>
          </div>
        </header>
        <p className="notice" role="status">
          Only the owner can view or replace the sync token.
        </p>
      </>
    );
  }

  const status = await getSyncTokenStatus();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Sync token</h1>
          <p className="sub">
            The secret token Khata Sync uses to push books from Tally. Only a hash is kept on the server, and a new
            token replaces the old one immediately.
          </p>
        </div>
      </header>
      <SyncTokenPanel status={status} />
    </>
  );
}
