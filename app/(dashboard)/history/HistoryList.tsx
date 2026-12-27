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
      {/* After a restore, the undo box below already says what happened. */}
      {feedback && !(feedback.status === "ok" && undo) && (
        <p className="notice" role="status">
          {feedback.message}
        </p>
      )}

      {canRestore && undo && (
        <form action={undoAction} className="notice with-action">
          <p>
            The dashboard is showing the copy from {shortDate(undo.restoredDay)}. Undo to go back to the books synced on{" "}
            {shortDate(undo.syncedAt)}.
          </p>
          <button type="submit" className="button quiet" disabled={undoPending}>
            {undoPending ? "Undoing" : "Undo restore"}
          </button>
        </form>
      )}

      <section>
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th className="optional">Company</th>
                <th className="r optional">Ledgers</th>
                <th className="r optional">Entries</th>
                <th className="r optional">Open bills</th>
                {canRestore && <th className="r"><span className="sr">Restore</span></th>}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const confirming = confirmDay === entry.day;
                return (
                  <tr key={entry.day}>
                    <td>
                      <span className="strong">{shortDate(entry.day)}</span>
                      <span className="under">Last sync at {entry.syncedAt.slice(11, 16)}</span>
                    </td>
                    <td className="wrap optional">{entry.company}</td>
                    <td className="r optional">{entry.ledgers}</td>
                    <td className="r optional">{entry.vouchers}</td>
                    <td className="r optional">{entry.bills === null ? "-" : entry.bills}</td>
                    {canRestore && (
                      <td className="r">
                        {confirming ? (
                          <form
                            action={async (fd) => {
                              setConfirmDay(null);
                              await restoreAction(fd);
                            }}
                            className="actions"
                          >
                            <input type="hidden" name="day" value={entry.day} />
                                                        <button type="submit" className="button small" disabled={restorePending}>
                              Show this copy
                            </button>
                            <button
                              type="button"
                              className="button quiet"
                              onClick={() => setConfirmDay(null)}
                              disabled={restorePending}
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="button quiet"
                            aria-label={`Restore ${shortDate(entry.day)}`}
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
                    No copies yet. The first is saved the next time Tally syncs.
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
