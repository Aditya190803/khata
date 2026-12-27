"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkLoginLimit, clientAddress, recordLoginFailure } from "@/lib/rate-limit";
import { authenticate, COOKIE, createSession, safeNext, SESSION_SECONDS } from "@/lib/session";

export type LoginState = { error: string; name: string };

export async function signIn(_: LoginState, form: FormData): Promise<LoginState> {
  const name = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  if (!name.trim() || !password) return { error: "Enter your username and password.", name };

  const reqHeaders = await headers();
  const address = clientAddress(reqHeaders);
  const limit = await checkLoginLimit(address);
  if (!limit.allowed) {
    return { error: limit.message, name };
  }

  const role = authenticate(name, password);
  if (!role) {
    const recorded = await recordLoginFailure(address, Date.now(), limit.record);
    // Slows down guessing without getting in the way of a typo.
    await new Promise((r) => setTimeout(r, 800));
    if (recorded.locked && recorded.message) {
      return { error: recorded.message, name };
    }
    return { error: "That username and password don't match. Check both and try again.", name };
  }
  // The office server is reached over plain HTTP inside Tailscale, where a secure cookie would be dropped.
  const secure = reqHeaders.get("x-forwarded-proto") === "https";
  (await cookies()).set(COOKIE, createSession(role), {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  redirect(safeNext(form.get("next")));
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
  redirect("/login");
}
