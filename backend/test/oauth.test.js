// Google sign-in: the OAuth `state` check against login CSRF. No network: Google is never called.
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";

const stateCookie = (res) => (res.headers["set-cookie"] ?? []).find((c) => c.startsWith("oauth_state="));

test("starting Google sign-in sends a random state to Google and keeps it in a short-lived cookie", async () => {
  const res = await request(app).get("/auth/google");
  assert.equal(res.status, 302);
  const location = new URL(res.headers.location);
  assert.equal(location.hostname, "accounts.google.com");
  const state = location.searchParams.get("state");
  assert.ok(state && state.length >= 32, "state is long and random");
  const cookie = stateCookie(res);
  assert.ok(cookie.includes(`oauth_state=${state}`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Max-Age=600/);

  const again = new URL((await request(app).get("/auth/google")).headers.location).searchParams.get("state");
  assert.notEqual(again, state, "a new state every time");
});

test("the callback refuses a missing or mismatched state before talking to Google", async () => {
  const state = "a".repeat(43);
  for (const [query, cookie] of [
    [`?code=x&state=${state}`, null], // no cookie: someone else's link
    [`?code=x`, `oauth_state=${state}`], // no state
    [`?code=x&state=${"b".repeat(43)}`, `oauth_state=${state}`], // different state
    [`?code=x&state=short`, `oauth_state=short`], // too short to be ours
  ]) {
    const req = request(app).get(`/auth/google/callback${query}`);
    const res = await (cookie ? req.set("Cookie", cookie) : req);
    assert.equal(res.status, 302, query);
    assert.equal(res.headers.location, "http://localhost:3000/login?error=google", query);
    assert.match(stateCookie(res) ?? "", /oauth_state=;/, "the state cookie is cleared");
  }
});
