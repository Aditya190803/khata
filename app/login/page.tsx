import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { COOKIE, hasLogin, isSession, safeNext } from "@/lib/session";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in to Khata", robots: { index: false } };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safeNext((await searchParams).next);
  // Without a password set there is nothing to sign in to, so the dashboard answers for itself.
  if (!hasLogin() || isSession((await cookies()).get(COOKIE)?.value)) redirect(next);
  return (
    <main className="login">
      <Brand href="/" />
      <h1>Sign in to your dashboard</h1>
      <LoginForm next={next} />
      <p className="sub">Forgotten the login? Ask whoever set up Khata for you.</p>
    </main>
  );
}
