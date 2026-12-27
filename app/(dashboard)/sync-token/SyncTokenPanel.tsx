"use client";

import { useActionState, useState } from "react";
import { CopyText } from "@/components/CopyText";
import { shortDate } from "@/lib/format";
import type { SyncTokenStatus } from "@/lib/sync-token";
import { createSyncTokenAction, type SyncTokenActionState } from "./actions";

const initial: SyncTokenActionState = {
  status: "idle",
  message: "",
  token: null,
  createdAt: null,
};

export function SyncTokenPanel({ status }: { status: SyncTokenStatus }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(createSyncTokenAction, initial);

  return (
    <>
      {state.status === "error" && (
        <p className="notice" role="alert">
          {state.message}
        </p>
      )}

      {state.status === "ok" && state.token && (
        <section className="block">
          <div className="notice" role="status">
            <p style={{ margin: "0 0 8px" }}>
              <strong>Save this sync token now. It is shown only once.</strong>
            </p>
            <CopyText text={state.token} />
            <p className="sub">
              The previous token has stopped working immediately. Open Khata Sync on the Tally PC (right-click the tray
              icon, choose Settings, paste this token into Sync token, and click Save) or update{" "}
              <code className="mono">sync_token</code> in <code className="mono">khata.ini</code>.
            </p>
          </div>
        </section>
      )}

      <section className="block">
        <h2>Current token</h2>
        <p className="sub">
          {status.source === "stored" && status.createdAt
            ? `Active token created on ${shortDate(status.createdAt)} (stored only as a hash; SYNC_TOKEN environment variable is no longer used).`
            : status.source === "env"
              ? "Using the SYNC_TOKEN environment variable on the server. Creating a token here replaces it immediately."
              : "No sync token is set yet. Create one below to let Khata Sync push books here."}
        </p>

        <div style={{ marginTop: "16px" }}>
          {status.configured && !confirming ? (
            <button type="button" className="button" onClick={() => setConfirming(true)}>
              Create new sync token
            </button>
          ) : (
            <form
              action={async () => {
                setConfirming(false);
                await action();
              }}
              style={{ display: "inline-flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}
            >
              {status.configured && (
                <span className="muted">
                  The current token will stop working right away and Khata Sync will need the new one.
                </span>
              )}
              <button type="submit" className="button" disabled={pending}>
                {pending
                  ? "Creating"
                  : status.configured
                    ? "Confirm and replace token"
                    : "Create sync token"}
              </button>
              {status.configured && (
                <button type="button" onClick={() => setConfirming(false)} disabled={pending}>
                  Cancel
                </button>
              )}
            </form>
          )}
        </div>
      </section>
    </>
  );
}
