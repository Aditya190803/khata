// Sync token creation, hash-only storage, and env fallback replacement. Run: npm test
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { getSyncTokenStatus, rotateSyncToken, SYNC_TOKEN_KEY, verifySyncAuth } from "../lib/sync-token.ts";

test("SYNC_TOKEN env stays valid until a dashboard token is created, then only the hashed token works", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "khata-tok-"));
  const prevDir = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    // Nothing configured at all.
    const noneStatus = await getSyncTokenStatus(undefined, "");
    assert.deepEqual(noneStatus, { configured: false, source: "none", createdAt: null });
    assert.deepEqual(await verifySyncAuth("Bearer anything", undefined, ""), { configured: false, ok: false });

    // Env token works before any token is created on the page.
    const envStatus = await getSyncTokenStatus(undefined, "env-secret");
    assert.deepEqual(envStatus, { configured: true, source: "env", createdAt: null });
    assert.deepEqual(await verifySyncAuth("Bearer env-secret", undefined, "env-secret"), { configured: true, ok: true });
    assert.deepEqual(await verifySyncAuth("Bearer wrong", undefined, "env-secret"), { configured: true, ok: false });
    assert.deepEqual(await verifySyncAuth(null, undefined, "env-secret"), { configured: true, ok: false });

    // Create first dashboard token.
    const first = await rotateSyncToken();
    assert.ok(first.token.length >= 32);

    // Stored file must contain ONLY a hash and salt, never the plaintext token.
    const rawFile = readFileSync(path.join(dir, SYNC_TOKEN_KEY), "utf8");
    assert.equal(rawFile.includes(first.token), false);
    const stored = JSON.parse(rawFile);
    assert.equal(stored.algorithm, "sha256");
    assert.match(stored.hash, /^[0-9a-f]{64}$/);

    // Status now reports stored source.
    const storedStatus = await getSyncTokenStatus(undefined, "env-secret");
    assert.equal(storedStatus.source, "stored");
    assert.equal(storedStatus.createdAt, first.createdAt);

    // New token works immediately; env token stops working immediately!
    assert.deepEqual(await verifySyncAuth(`Bearer ${first.token}`, undefined, "env-secret"), {
      configured: true,
      ok: true,
    });
    assert.deepEqual(await verifySyncAuth("Bearer env-secret", undefined, "env-secret"), {
      configured: true,
      ok: false,
    });

    // Rotating again immediately invalidates the first token.
    const second = await rotateSyncToken();
    assert.notEqual(second.token, first.token);
    assert.deepEqual(await verifySyncAuth(`Bearer ${first.token}`, undefined, "env-secret"), {
      configured: true,
      ok: false,
    });
    assert.deepEqual(await verifySyncAuth(`Bearer ${second.token}`, undefined, "env-secret"), {
      configured: true,
      ok: true,
    });
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
  }
});
