import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readStateJson, writeStateJson } from "./state-store.ts";
import { extractBearer, tokensMatch } from "./sync.ts";

// Rotating sync token managed from the dashboard by the owner.
// Only a salted SHA-256 hash of the high-entropy token is stored; plaintext is
// returned once at creation time and never logged or stored.
// Until the first token is created here, the SYNC_TOKEN env var stays valid.

export const SYNC_TOKEN_KEY = "sync-token.json";

export type StoredSyncToken = {
  algorithm: "sha256";
  salt: string;
  hash: string;
  createdAt: string;
};

export type SyncTokenStore = {
  read: () => Promise<StoredSyncToken | null>;
  write: (record: StoredSyncToken) => Promise<void>;
};

const defaultStore: SyncTokenStore = {
  read: () => readStateJson<StoredSyncToken>(SYNC_TOKEN_KEY),
  write: (record) => writeStateJson(SYNC_TOKEN_KEY, record),
};

function hashToken(token: string, salt: string): Buffer {
  return createHash("sha256").update(salt).update(":").update(token).digest();
}

export function generateSyncToken(): string {
  // 256 bits of randomness, base64url (safe in HTTP headers and khata.ini).
  return randomBytes(32).toString("base64url");
}

function isStoredRecord(x: StoredSyncToken | null): x is StoredSyncToken {
  return Boolean(
    x &&
      x.algorithm === "sha256" &&
      typeof x.salt === "string" &&
      x.salt.length >= 16 &&
      typeof x.hash === "string" &&
      /^[0-9a-f]{64}$/i.test(x.hash) &&
      typeof x.createdAt === "string",
  );
}

/**
 * Create and store a brand new sync token hash, immediately replacing any
 * earlier token (including the SYNC_TOKEN environment variable).
 */
export async function rotateSyncToken(
  store: SyncTokenStore = defaultStore,
  now = new Date(),
): Promise<{ token: string; createdAt: string }> {
  const token = generateSyncToken();
  const salt = randomBytes(16).toString("hex");
  const hash = hashToken(token, salt).toString("hex");
  const createdAt = now.toISOString();
  await store.write({ algorithm: "sha256", salt, hash, createdAt });
  return { token, createdAt };
}

export type SyncTokenStatus = {
  configured: boolean;
  source: "stored" | "env" | "none";
  createdAt: string | null;
};

export async function getSyncTokenStatus(
  store: SyncTokenStore = defaultStore,
  envToken = process.env.SYNC_TOKEN,
): Promise<SyncTokenStatus> {
  const stored = await store.read();
  if (isStoredRecord(stored)) {
    return { configured: true, source: "stored", createdAt: stored.createdAt };
  }
  if (envToken) {
    return { configured: true, source: "env", createdAt: null };
  }
  return { configured: false, source: "none", createdAt: null };
}

/**
 * Verify Authorization: Bearer <token>.
 * Once a token has been created in the dashboard store, SYNC_TOKEN env is no
 * longer accepted; only the stored hash is checked.
 */
export async function verifySyncAuth(
  header: string | null,
  store: SyncTokenStore = defaultStore,
  envToken = process.env.SYNC_TOKEN,
): Promise<{ configured: boolean; ok: boolean }> {
  const stored = await store.read();
  const given = extractBearer(header);

  if (isStoredRecord(stored)) {
    if (given === null) return { configured: true, ok: false };
    const candidate = hashToken(given, stored.salt);
    const expected = Buffer.from(stored.hash, "hex");
    const ok = candidate.length === expected.length && timingSafeEqual(candidate, expected);
    return { configured: true, ok };
  }

  if (!envToken) {
    return { configured: false, ok: false };
  }
  if (given === null) return { configured: true, ok: false };
  return { configured: true, ok: tokensMatch(given, envToken) };
}
