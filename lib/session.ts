import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Sign-in for the dashboard. The cookie holds the role, an expiry time, and an HMAC
// signature over both. The signing key comes from that role's credentials, so changing
// a password signs that role out immediately. Old 2-part cookies fail safely.

export const COOKIE = "khata_session";
export const SESSION_SECONDS = 30 * 86400;

export type Role = "owner" | "accountant";

export const hasOwnerLogin = () => Boolean(process.env.DASHBOARD_PASSWORD);
export const hasAccountantLogin = () => Boolean(process.env.ACCOUNTANT_PASSWORD);
export const hasLogin = () => hasOwnerLogin() || hasAccountantLogin();

const ownerUser = () => process.env.DASHBOARD_USER ?? "agency";
const accountantUser = () => process.env.ACCOUNTANT_USER ?? "accountant";

const digest = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

function roleCredentials(role: Role): { user: string; password: string } | null {
  if (role === "owner") {
    return process.env.DASHBOARD_PASSWORD
      ? { user: ownerUser(), password: process.env.DASHBOARD_PASSWORD }
      : null;
  }
  return process.env.ACCOUNTANT_PASSWORD
    ? { user: accountantUser(), password: process.env.ACCOUNTANT_PASSWORD }
    : null;
}

function sign(role: Role, expires: string): string | null {
  const creds = roleCredentials(role);
  if (!creds) return null;
  const key = digest(
    JSON.stringify(["khata-session-v2", role, creds.user, creds.password, process.env.SYNC_TOKEN ?? ""]),
  );
  return createHmac("sha256", key).update(`${role}.${expires}`).digest("base64url");
}

/** Check credentials against owner and optional accountant logins in constant time. */
export function authenticate(name: string, password: string): Role | null {
  if (!hasLogin()) return null;
  const givenName = name.trim().toLowerCase();

  const ownerCreds = roleCredentials("owner");
  const ownerNameOk = same(givenName, (ownerCreds?.user ?? "").toLowerCase());
  const ownerPassOk = same(password, ownerCreds?.password ?? "");
  const ownerMatch = Boolean(ownerCreds) && ownerNameOk && ownerPassOk;

  const acctCreds = roleCredentials("accountant");
  const acctNameOk = same(givenName, (acctCreds?.user ?? "").toLowerCase());
  const acctPassOk = same(password, acctCreds?.password ?? "");
  const acctMatch = Boolean(acctCreds) && acctNameOk && acctPassOk;

  if (ownerMatch) return "owner";
  if (acctMatch) return "accountant";
  return null;
}

export function checkLogin(name: string, password: string): boolean {
  return authenticate(name, password) !== null;
}

export function createSession(role: Role = "owner", now = Date.now()): string {
  const expires = String(Math.floor(now / 1000) + SESSION_SECONDS);
  const sig = sign(role, expires);
  if (!sig) throw new Error(`Cannot create ${role} session without password configured`);
  return `${role}.${expires}.${sig}`;
}

export function sessionRole(value: string | undefined, now = Date.now()): Role | null {
  if (!value || !hasLogin()) return null;
  const parts = value.split(".");
  // Old 2-part cookies (expires.signature) fail safely here.
  if (parts.length !== 3) return null;
  const [role, expires, signature] = parts;
  if ((role !== "owner" && role !== "accountant") || !expires || !signature || !/^\d+$/.test(expires)) {
    return null;
  }
  const expected = sign(role, expires);
  if (!expected) return null;
  if (!same(signature, expected)) return null;
  if (Number(expires) * 1000 <= now) return null;
  return role;
}

export function isSession(value: string | undefined, now = Date.now()): boolean {
  return sessionRole(value, now) !== null;
}

export function canManage(role: Role | null): boolean {
  return role === "owner";
}

/** Only ever send people to a page on this site after signing in. */
export function safeNext(next: unknown) {
  if (typeof next !== "string" || !/^\/(?![/\\])/.test(next) || /[\\\x00-\x1f]/.test(next)) return "/overview";
  return next === "/" || next.startsWith("/login") ? "/overview" : next;
}
