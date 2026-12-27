"use server";

import { revalidatePath } from "next/cache";
import { restoreHistoryDay, undoRestore } from "@/lib/history";

export type HistoryActionState = { status: "idle" | "ok" | "error"; message: string };

export async function restoreSnapshotAction(
  _: HistoryActionState,
  form: FormData,
): Promise<HistoryActionState> {
  const day = String(form.get("day") ?? "").trim();
  const res = await restoreHistoryDay(day);
  if (!res.ok) return { status: "error", message: res.error };
  revalidatePath("/", "layout");
  return {
    status: "ok",
    message: `Restored the copy from ${res.day}. The next sync from Tally will replace it.`,
  };
}

export async function undoRestoreAction(
  _: HistoryActionState,
): Promise<HistoryActionState> {
  const res = await undoRestore();
  if (!res.ok) return { status: "error", message: res.error };
  revalidatePath("/", "layout");
  return { status: "ok", message: "Undo complete. Restored the books from before." };
}
