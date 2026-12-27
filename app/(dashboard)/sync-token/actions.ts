"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { hasLogin } from "@/lib/session";
import { rotateSyncToken } from "@/lib/sync-token";

export type SyncTokenActionState = {
  status: "idle" | "ok" | "error";
  message: string;
  token: string | null;
  createdAt: string | null;
};

export async function createSyncTokenAction(
  _: SyncTokenActionState,
): Promise<SyncTokenActionState> {
  const auth = await requireOwner();
  if (!auth.ok) {
    return { status: "error", message: auth.error, token: null, createdAt: null };
  }
  // Without a password anyone could open the dashboard, so it must not start taking real books.
  if (process.env.NODE_ENV === "production" && !hasLogin()) {
    return {
      status: "error",
      message: "Set DASHBOARD_PASSWORD on the server first, so that only you can see the books.",
      token: null,
      createdAt: null,
    };
  }
  try {
    const { token, createdAt } = await rotateSyncToken();
    revalidatePath("/sync-token");
    return {
      status: "ok",
      message:
        "New sync token created.",
      token,
      createdAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not save the new sync token.";
    return { status: "error", message: msg, token: null, createdAt: null };
  }
}
