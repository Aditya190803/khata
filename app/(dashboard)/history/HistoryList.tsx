"use client";

import { useActionState, useState } from "react";
import type { HistoryEntry, UndoInfo } from "@/lib/history";
import { shortDate } from "@/lib/format";
import { restoreSnapshotAction, undoRestoreAction, type HistoryActionState } from "./actions";

const initial: HistoryActionState = { status: "idle", message: "" };

export function HistoryList({
  entries,
  undo,
  canRestore,
}: {
  entries: HistoryEntry[];
  undo: UndoInfo | null;
  canRestore: boolean;
}) {
  const [confirmDay, setConfirmDay] = useState<string | null>(null);
  const [restoreState, restoreAction, restorePending] = useActionState(restoreSnapshotAction, initial);
  const [undoState, undoAction, undoPending] = useActionState(undoRestoreAction, initial);

  const feedback =
    restoreState.status !== "idle"
      ? restoreState
      : undoState.status !== "idle"
        ? undoState
        : null;

  return (
    <>
      {feedback && (
        <p className="notice" role="status">
          {feedback.message}
        </p>
      )}

      {canRestore && undo && (
        <section className="block">
          <div className="notice">
            <p style={{ margin: "0 0 10px" }}>
              You restored the copy from {shortDate(undo.restoredDay)}. You can undo this and go back to{" "}
              {undo.company} ({shortDate(undo.syncedAt)}).
            </p>
            <form action={undoAction}>
              <button type="submit" className="button" disabled={undoPending}>
                {undoPending ? "Undoing" : "Undo restore"}
              </button>
            </form>
          </div>
        </section>
      )}

      <section className="block">
        <h2>Saved daily copies</h2>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th>Company</th>
                <th className="r">Ledgers</th>
                <th className="r">Vouchers</th>
                <th className="r">Open bills</th>
                {canRestore && <th className="r">Action</th>}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const confirming = confirmDay === entry.day;
                return (
                  <tr key={entry.day}>
                    <td>
                      <strong>{shortDate(entry.day)}</strong>
                      <span className="under mono">{entry.syncedAt}</span>
                    </td>
                    <td>{entry.company}</td>
                    <td className="r">{entry.ledgers}</td>
                    <td className="r">{entry.vouchers}</td>
                    <td className="r">{entry.bills === null ? "-" : entry.bills}</td>
                    {canRestore && (
                      <td className="r">
                        {confirming ? (
                          <form
                            action={async (fd) => {
                              setConfirmDay(null);
                              await restoreAction(fd);
                            }}
                            style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}
                          >
                            <input type="hidden" name="day" value={entry.day} />
                            <span className="muted">Replace current copy?</span>
                            <button type="submit" className="button" disabled={restorePending}>
                              {restorePending ? "Restoring" : "Confirm restore"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDay(null)}
                              disabled={restorePending}
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDay(entry.day)}
                            disabled={restorePending}
                          >
                            Restore
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={canRestore ? 6 : 5} className="empty">
                    No daily copies saved yet. One copy is saved each day when Tally syncs.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
