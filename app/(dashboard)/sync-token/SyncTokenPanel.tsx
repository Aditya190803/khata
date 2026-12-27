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
        <div className="notice token" role="status">
          <h2>Copy your new token now</h2>
          <p className="sub">It is shown only once, and the old one has stopped working.</p>
          <CopyText text={state.token} />
          <p className="sub">
            On the Tally PC, right-click the Khata icon by the clock, choose Settings, paste it into Sync token and save.
          </p>
        </div>
      )}

      <section>
        <p>
          {status.source === "stored" && status.createdAt
            ? `The current token was created on ${shortDate(status.createdAt)}.`
            : status.source === "env"
              ? "The current token is the SYNC_TOKEN set on the server. A new one made here replaces it."
              : "There is no token yet, so Tally can't sync to this dashboard."}
        </p>

        {status.configured && !confirming ? (
          <button type="button" className="button quiet" onClick={() => setConfirming(true)}>
            Replace token
          </button>
        ) : (
          <form
            action={async () => {
              setConfirming(false);
              await action();
            }}
          >
            {status.configured && (
              <p>Syncing stops until you paste the new token into Khata Sync on the Tally PC.</p>
            )}
            <div className="actions">
              <button type="submit" className="button small" disabled={pending}>
                {pending ? "Creating" : status.configured ? "Replace it now" : "Create token"}
              </button>
              {status.configured && (
                <button type="button" className="button quiet" onClick={() => setConfirming(false)} disabled={pending}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}
      </section>
    </>
  );
}
