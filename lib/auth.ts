import { cookies } from "next/headers";
import { canManage, COOKIE, hasLogin, sessionRole, type Role } from "./session.ts";

/**
 * Current signed-in role on the server.
 * When login is disabled (local dev without passwords), defaults to "owner"
 * unless production has SYNC_TOKEN set without a password (blocked by proxy too).
 */
export async function currentRole(): Promise<Role | null> {
  if (!hasLogin()) {
    if (process.env.NODE_ENV === "production" && process.env.SYNC_TOKEN) return null;
    return "owner";
  }
  const value = (await cookies()).get(COOKIE)?.value;
  return sessionRole(value);
}

export async function requireOwner(): Promise<{ ok: true } | { ok: false; error: string }> {
  const role = await currentRole();
  if (!canManage(role)) {
    return { ok: false, error: "Only the owner can do this." };
  }
  return { ok: true };
}
