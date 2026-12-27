// The dashboard's front door and role-signed sessions. Run: npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  authenticate,
  canManage,
  checkLogin,
  createSession,
  isSession,
  safeNext,
  SESSION_SECONDS,
  sessionRole,
} from "../lib/session.ts";

beforeEach(() => {
  Object.assign(process.env, {
    DASHBOARD_USER: "agency",
    DASHBOARD_PASSWORD: "right",
    SYNC_TOKEN: "t",
  });
  delete process.env.ACCOUNTANT_USER;
  delete process.env.ACCOUNTANT_PASSWORD;
});

test("only the right username and password sign in", () => {
  assert.equal(checkLogin(" Agency ", "right"), true);
  assert.equal(authenticate(" Agency ", "right"), "owner");
  for (const [u, p] of [
    ["agency", "Right"],
    ["agency", ""],
    ["", "right"],
    ["other", "right"],
    ["accountant", ""],
  ]) {
    assert.equal(checkLogin(u, p), false);
    assert.equal(authenticate(u, p), null);
  }
  delete process.env.DASHBOARD_PASSWORD;
  assert.equal(checkLogin("agency", ""), false);
  assert.equal(checkLogin("agency", "undefined"), false);
});

test("optional accountant login works alongside owner login", () => {
  process.env.ACCOUNTANT_PASSWORD = "ca-secret";
  assert.equal(authenticate("agency", "right"), "owner");
  assert.equal(authenticate("accountant", "ca-secret"), "accountant");
  assert.equal(authenticate(" ACCOUNTANT ", "ca-secret"), "accountant");
  assert.equal(authenticate("accountant", "right"), null);
  assert.equal(authenticate("agency", "ca-secret"), null);

  process.env.ACCOUNTANT_USER = "mehta-ca";
  assert.equal(authenticate("accountant", "ca-secret"), null);
  assert.equal(authenticate("mehta-ca", "ca-secret"), "accountant");
});

test("a session carries the role under signature, resists tampering, and rejects old 2-part cookies", () => {
  process.env.ACCOUNTANT_PASSWORD = "ca-secret";
  const now = Date.now();
  const ownerCookie = createSession("owner", now);
  const acctCookie = createSession("accountant", now);

  assert.equal(sessionRole(ownerCookie, now), "owner");
  assert.equal(sessionRole(acctCookie, now), "accountant");
  assert.equal(isSession(ownerCookie, now), true);
  assert.equal(isSession(acctCookie, now), true);
  assert.equal(canManage(sessionRole(ownerCookie, now)), true);
  assert.equal(canManage(sessionRole(acctCookie, now)), false);
  assert.equal(canManage(null), false);

  // Expiry check.
  assert.equal(isSession(ownerCookie, now + SESSION_SECONDS * 1000 + 1000), false);
  assert.equal(sessionRole(acctCookie, now + SESSION_SECONDS * 1000 + 1000), null);

  // Role escalation tampering must fail.
  const [, acctExp, acctSig] = acctCookie.split(".");
  assert.equal(sessionRole(`owner.${acctExp}.${acctSig}`, now), null);

  // Old 2-part cookie format (expires.signature) must fail safely.
  const [, ownerExp, ownerSig] = ownerCookie.split(".");
  for (const bad of [
    undefined,
    "",
    ".",
    `${ownerExp}.${ownerSig}`,
    `owner.${ownerExp}`,
    `owner.${Number(ownerExp) + 9}.${ownerSig}`,
    `owner.${ownerExp}.`,
    `owner.${ownerExp}.x`,
    `admin.${ownerExp}.${ownerSig}`,
    `${ownerCookie}.x`,
  ]) {
    assert.equal(isSession(bad, now), false, String(bad));
    assert.equal(sessionRole(bad, now), null, String(bad));
  }

  // Changing accountant password invalidates accountant cookie without signing out owner.
  process.env.ACCOUNTANT_PASSWORD = "ca-changed";
  assert.equal(sessionRole(acctCookie, now), null);
  assert.equal(sessionRole(ownerCookie, now), "owner");

  // Unsetting accountant password invalidates accountant sessions.
  delete process.env.ACCOUNTANT_PASSWORD;
  assert.equal(sessionRole(acctCookie, now), null);

  // Changing owner password invalidates owner cookie.
  process.env.DASHBOARD_PASSWORD = "changed";
  assert.equal(sessionRole(ownerCookie, now), null);
  delete process.env.DASHBOARD_PASSWORD;
  assert.equal(isSession(ownerCookie, now), false);
});

test("signing in never sends anyone to another site", () => {
  assert.equal(safeNext("/party/Haldi%20%26%20Sons"), "/party/Haldi%20%26%20Sons");
  for (const bad of [
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "/\t/evil.example",
    "/a\\b",
    "",
    undefined,
    ["/x"],
    "/",
    "/login?next=/x",
  ]) {
    assert.equal(safeNext(bad), "/overview", String(bad));
  }
});
