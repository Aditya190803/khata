"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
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
  try {
    const { token, createdAt } = await rotateSyncToken();
    revalidatePath("/sync-token");
    return {
      status: "ok",
      message:
        "New sync token created. Copy it now because it will not be shown again, and update the token in Khata Sync.",
      token,
      createdAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not save the new sync token.";
    return { status: "error", message: msg, token: null, createdAt: null };
  }
}
