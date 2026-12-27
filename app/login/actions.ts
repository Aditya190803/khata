"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkLogin, COOKIE, createSession, safeNext, SESSION_SECONDS } from "@/lib/session";

export type LoginState = { error: string; name: string };

export async function signIn(_: LoginState, form: FormData): Promise<LoginState> {
  const name = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  if (!name.trim() || !password) return { error: "Enter your username and password.", name };
  if (!checkLogin(name, password)) {
    // Slows down guessing without getting in the way of a typo.
    await new Promise((r) => setTimeout(r, 800));
    return { error: "That username and password don't match. Check both and try again.", name };
  }
  // The office server is reached over plain HTTP inside Tailscale, where a secure cookie would be dropped.
  const secure = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(COOKIE, createSession(), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: SESSION_SECONDS });
  redirect(safeNext(form.get("next")));
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
  redirect("/login");
}
