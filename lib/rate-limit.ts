import { createHash } from "node:crypto";
import { readStateJson, writeStateJson } from "./state-store.ts";

// Per-visitor-address rate limiting for sign-in failures.
// Stored as one small JSON file/blob per hashed address so different visitors
// cannot lock each other out, and written ONLY on failed sign-in attempts.

export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

export type LimitRecord = {
  count: number;
  windowStart: number;
  lockedUntil: number;
};

export type LimitStore = {
  read: (key: string) => Promise<LimitRecord | null>;
  write: (key: string, record: LimitRecord) => Promise<void>;
};

const defaultStore: LimitStore = {
  read: (key) => readStateJson<LimitRecord>(key),
  write: (key, record) => writeStateJson(key, record),
};

function cleanIp(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed && trimmed.length <= 128 ? trimmed : null;
}

function firstIp(header: string | null): string | null {
  if (!header) return null;
  return cleanIp(header.split(",")[0] ?? null);
}

function lastIp(header: string | null): string | null {
  if (!header) return null;
  const parts = header.split(",").map((p) => p.trim()).filter(Boolean);
  return cleanIp(parts[parts.length - 1] ?? null);
}

/**
 * Determine the visitor's IP address without trusting spoofable client headers
 * more than needed.
 * - On Vercel: trust platform-set x-vercel-forwarded-for / x-real-ip.
 * - Elsewhere (Docker / reverse proxy): the rightmost x-forwarded-for entry, which the
 *   proxy adds itself. x-real-ip is a fallback, because not every proxy overwrites it.
 */
export function clientAddress(
  headers: Pick<Headers, "get">,
  env: Record<string, string | undefined> = process.env,
): string {
  if (env.VERCEL) {
    const platformIp = firstIp(headers.get("x-vercel-forwarded-for")) ?? firstIp(headers.get("x-real-ip"));
    if (platformIp) return platformIp;
  }
  const forwarded = lastIp(headers.get("x-forwarded-for"));
  if (forwarded) return forwarded;
  const realIp = firstIp(headers.get("x-real-ip"));
  if (realIp) return realIp;
  return "unknown";
}

export function rateLimitKey(address: string): string {
  const hash = createHash("sha256").update(`khata-login-limit:${address}`).digest("hex").slice(0, 32);
  return `rate-limit/${hash}.json`;
}

export function formatRetryWait(seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) return s === 1 ? "1 second" : `${s} seconds`;
  const mins = Math.ceil(s / 60);
  return mins === 1 ? "1 minute" : `${mins} minutes`;
}

export function lockoutMessage(retryAfterSeconds: number): string {
  return `Too many wrong sign-in attempts. Try again in ${formatRetryWait(retryAfterSeconds)}.`;
}

export type LimitCheck =
  | { allowed: true; record: LimitRecord | null }
  | { allowed: false; retryAfterSeconds: number; message: string };

/**
 * Check whether an address is currently locked out.
 * Never writes to the store. If the store fails, allows sign-in to proceed.
 */
export async function checkLoginLimit(
  address: string,
  now = Date.now(),
  store: LimitStore = defaultStore,
): Promise<LimitCheck> {
  try {
    const record = await store.read(rateLimitKey(address));
    if (record && typeof record.lockedUntil === "number" && record.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return { allowed: false, retryAfterSeconds, message: lockoutMessage(retryAfterSeconds) };
    }
    return { allowed: true, record: record ?? null };
  } catch {
    // Store outage must never block the owner from signing in.
    return { allowed: true, record: null };
  }
}

export type FailureResult = {
  locked: boolean;
  retryAfterSeconds: number;
  message: string | null;
};

/**
 * Record a failed sign-in attempt for an address.
 * If the store fails, swallows the error so sign-in still responds normally.
 */
export async function recordLoginFailure(
  address: string,
  now = Date.now(),
  priorRecord?: LimitRecord | null,
  store: LimitStore = defaultStore,
): Promise<FailureResult> {
  const key = rateLimitKey(address);
  let record: LimitRecord | null = priorRecord ?? null;
  if (priorRecord === undefined) {
    try {
      record = await store.read(key);
    } catch {
      record = null;
    }
  }

  const active =
    record &&
    typeof record.count === "number" &&
    typeof record.windowStart === "number" &&
    now - record.windowStart <= LOGIN_WINDOW_MS &&
    !(record.lockedUntil > 0 && record.lockedUntil <= now)
      ? record
      : null;

  const count = active ? active.count + 1 : 1;
  const windowStart = active ? active.windowStart : now;
  const lockedUntil = count >= MAX_LOGIN_FAILURES ? now + LOGIN_LOCKOUT_MS : 0;

  try {
    await store.write(key, { count, windowStart, lockedUntil });
  } catch {
    // Store outage must never crash sign-in.
  }

  if (lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((lockedUntil - now) / 1000);
    return { locked: true, retryAfterSeconds, message: lockoutMessage(retryAfterSeconds) };
  }
  return { locked: false, retryAfterSeconds: 0, message: null };
}
