// The dashboard's front door. Run: npm test
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { checkLogin, createSession, isSession, safeNext, SESSION_SECONDS } from "../lib/session.ts";

beforeEach(() => Object.assign(process.env, { DASHBOARD_USER: "agency", DASHBOARD_PASSWORD: "right", SYNC_TOKEN: "t" }));

test("only the right username and password sign in", () => {
  assert.equal(checkLogin(" Agency ", "right"), true);
  for (const [u, p] of [["agency", "Right"], ["agency", ""], ["", "right"], ["other", "right"]]) assert.equal(checkLogin(u, p), false);
  delete process.env.DASHBOARD_PASSWORD;
  assert.equal(checkLogin("agency", ""), false);
  assert.equal(checkLogin("agency", "undefined"), false);
});

test("a session cannot be forged, stretched or outlive a password change", () => {
  const now = Date.now();
  const s = createSession(now);
  assert.equal(isSession(s, now), true);
  assert.equal(isSession(s, now + SESSION_SECONDS * 1000 + 1000), false);
  const [expires, signature] = s.split(".");
  for (const bad of [undefined, "", ".", expires, `${Number(expires) + 9}.${signature}`, `${expires}.`, `${expires}.x`, `${s}.x`]) {
    assert.equal(isSession(bad, now), false, String(bad));
  }
  process.env.DASHBOARD_PASSWORD = "changed";
  assert.equal(isSession(s, now), false);
  delete process.env.DASHBOARD_PASSWORD;
  assert.equal(isSession(s, now), false);
});

test("signing in never sends anyone to another site", () => {
  assert.equal(safeNext("/party/Haldi%20%26%20Sons"), "/party/Haldi%20%26%20Sons");
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "/\t/evil.example", "/a\\b", "", undefined, ["/x"], "/", "/login?next=/x"]) {
    assert.equal(safeNext(bad), "/overview", String(bad));
  }
});
