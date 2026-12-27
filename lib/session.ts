import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Sign-in for the dashboard. The cookie holds an expiry time and a signature. The signing key
// comes from the login itself, so changing the password signs everyone out.

export const COOKIE = "khata_session";
export const SESSION_SECONDS = 30 * 86400;

export const hasLogin = () => Boolean(process.env.DASHBOARD_PASSWORD);
const user = () => process.env.DASHBOARD_USER ?? "agency";

const digest = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

function sign(expires: string) {
  const key = digest(JSON.stringify(["khata-session", user(), process.env.DASHBOARD_PASSWORD, process.env.SYNC_TOKEN ?? ""]));
  return createHmac("sha256", key).update(expires).digest("base64url");
}

export function checkLogin(name: string, password: string) {
  if (!hasLogin()) return false;
  // Check both every time, so the answer takes equally long whichever is wrong.
  const nameOk = same(name.trim().toLowerCase(), user().toLowerCase());
  const passwordOk = same(password, process.env.DASHBOARD_PASSWORD!);
  return nameOk && passwordOk;
}

export function createSession(now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + SESSION_SECONDS);
  return `${expires}.${sign(expires)}`;
}

export function isSession(value: string | undefined, now = Date.now()) {
  if (!value || !hasLogin()) return false;
  const [expires, signature, extra] = value.split(".");
  if (!expires || !signature || extra !== undefined || !/^\d+$/.test(expires)) return false;
  return same(signature, sign(expires)) && Number(expires) * 1000 > now;
}

/** Only ever send people to a page on this site after signing in. */
export function safeNext(next: unknown) {
  if (typeof next !== "string" || !/^\/(?![/\\])/.test(next) || /[\\\x00-\x1f]/.test(next)) return "/overview";
  return next === "/" || next.startsWith("/login") ? "/overview" : next;
}
