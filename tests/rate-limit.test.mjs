// Per-address login rate limiting. Run: npm test
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  checkLoginLimit,
  clientAddress,
  formatRetryWait,
  LOGIN_LOCKOUT_MS,
  LOGIN_WINDOW_MS,
  MAX_LOGIN_FAILURES,
  recordLoginFailure,
} from "../lib/rate-limit.ts";

test("clientAddress uses Vercel header on Vercel and resists spoofed x-forwarded-for", () => {
  const vercelHeaders = new Headers({
    "x-forwarded-for": "1.1.1.1, 2.2.2.2",
    "x-vercel-forwarded-for": "203.0.113.10",
  });
  assert.equal(clientAddress(vercelHeaders, { VERCEL: "1" }), "203.0.113.10");

  // Outside Vercel, ignore spoofed x-vercel-forwarded-for and take rightmost proxy-appended x-forwarded-for.
  const selfHostedHeaders = new Headers({
    "x-vercel-forwarded-for": "198.51.100.99",
    "x-forwarded-for": "1.1.1.1, 198.51.100.42",
  });
  assert.equal(clientAddress(selfHostedHeaders, {}), "198.51.100.42");

  // The proxy adds the last x-forwarded-for entry itself; a visitor could have sent x-real-ip.
  const nginxHeaders = new Headers({
    "x-real-ip": "198.51.100.7",
    "x-forwarded-for": "1.1.1.1, 198.51.100.42",
  });
  assert.equal(clientAddress(nginxHeaders, {}), "198.51.100.42");
  assert.equal(clientAddress(new Headers({ "x-real-ip": "198.51.100.7" }), {}), "198.51.100.7");

  assert.equal(clientAddress(new Headers(), {}), "unknown");
});

test("repeated wrong passwords lock out only the offending address, shared via store", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "khata-rl-"));
  const prevDir = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    let now = 1_700_000_000_000;
    const attacker = "203.0.113.50";
    const owner = "203.0.113.99";

    for (let i = 1; i < MAX_LOGIN_FAILURES; i++) {
      const chk = await checkLoginLimit(attacker, now);
      assert.equal(chk.allowed, true);
      const rec = await recordLoginFailure(attacker, now, chk.allowed ? chk.record : null);
      assert.equal(rec.locked, false);
    }

    // 5th failure triggers lockout with wait message.
    const beforeFifth = await checkLoginLimit(attacker, now);
    assert.equal(beforeFifth.allowed, true);
    const fifth = await recordLoginFailure(attacker, now, beforeFifth.allowed ? beforeFifth.record : null);
    assert.equal(fifth.locked, true);
    assert.ok(fifth.message?.includes("15 minutes"));

    // Attacker is now blocked immediately.
    const blocked = await checkLoginLimit(attacker, now + 60_000);
    assert.equal(blocked.allowed, false);
    if (!blocked.allowed) {
      assert.ok(blocked.message.includes("14 minutes"));
    }

    // Owner on another address is completely unaffected.
    const ownerCheck = await checkLoginLimit(owner, now + 60_000);
    assert.equal(ownerCheck.allowed, true);

    // After lockout expires, attacker can try again.
    const afterLockout = await checkLoginLimit(attacker, now + LOGIN_LOCKOUT_MS + 1000);
    assert.equal(afterLockout.allowed, true);

    // Window expiry resets failure count.
    const freshAfterWindow = await recordLoginFailure(
      attacker,
      now + LOGIN_LOCKOUT_MS + LOGIN_WINDOW_MS + 5000,
      afterLockout.allowed ? afterLockout.record : null,
    );
    assert.equal(freshAfterWindow.locked, false);
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkLoginLimit never writes and store failures never block sign-in", async () => {
  let writes = 0;
  const failingStore = {
    read: async () => {
      throw new Error("blob outage");
    },
    write: async () => {
      writes += 1;
      throw new Error("blob outage");
    },
  };

  const chk = await checkLoginLimit("203.0.113.1", Date.now(), failingStore);
  assert.equal(chk.allowed, true);
  assert.equal(writes, 0);

  const failRes = await recordLoginFailure("203.0.113.1", Date.now(), null, failingStore);
  assert.equal(failRes.locked, false);
  assert.equal(writes, 1);

  assert.equal(formatRetryWait(1), "1 second");
  assert.equal(formatRetryWait(45), "45 seconds");
  assert.equal(formatRetryWait(60), "1 minute");
  assert.equal(formatRetryWait(61), "2 minutes");
});
