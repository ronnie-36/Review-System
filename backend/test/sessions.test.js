// Stored sessions: "Remember me", signing out really ends a session, and "sign out everywhere".
// An in-memory store stands in for the database.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";
import app from "../app.js";
import config from "../config/env.js";
import { startSession } from "../middleware/auth.js";
import { memoryStore, setSessionStore } from "../services/sessionService.js";

const store = memoryStore(
  new Map([
    ["alice", { id: "alice", phone: "+919876500001", email: null, firstName: null, lastName: null, username: null }],
    ["bob", { id: "bob", phone: "+919876500002", email: null, firstName: null, lastName: null, username: null }],
  ])
);
before(() => setSessionStore(store));
after(() => setSessionStore(null));

/** Signs a user in the way the routes do; returns the cookie header value and its options. */
async function signIn(userId, options) {
  let cookie;
  await startSession({ cookie: (name, value, opts) => (cookie = { header: `${name}=${value}`, value, opts }) }, userId, options);
  return cookie;
}
const check = (cookie) => request(app).get("/auth/check").set("Cookie", cookie.header);
const DAY = 86_400_000;

test("sessions last the default, or REMEMBER_ME_DAYS with Remember me, and are httpOnly", async () => {
  const plain = await signIn("alice");
  assert.equal(plain.opts.maxAge, config.JWT_EXPIRES_IN_DAYS * DAY);
  assert.equal(plain.opts.httpOnly, true);
  const remembered = await signIn("alice", { remember: true });
  assert.equal(remembered.opts.maxAge, config.REMEMBER_ME_DAYS * DAY);
  const { exp, iat, r } = jwt.decode(remembered.value);
  assert.equal(exp - iat, config.REMEMBER_ME_DAYS * 86_400, "the token expires with the cookie");
  assert.equal(r, 1);
  assert.equal((await check(plain)).status, 200);
});

test("signing out ends the session: a copy of the cookie no longer works", async () => {
  const cookie = await signIn("alice");
  assert.equal((await check(cookie)).status, 200);
  const out = await request(app).post("/auth/logout").set("Cookie", cookie.header).send({});
  assert.equal(out.status, 200);
  const again = await check(cookie);
  assert.equal(again.status, 401, "the same cookie, replayed after sign-out");
  assert.match(String(again.headers["set-cookie"]), /jwt=;/, "and it's cleared");
});

test("sign out everywhere ends all of this account's sessions, not other people's", async () => {
  const phone = await signIn("alice");
  const laptop = await signIn("alice", { remember: true });
  const other = await signIn("bob");
  const res = await request(app).post("/auth/logout-all").set("Cookie", laptop.header).send({});
  assert.equal(res.status, 200);
  assert.equal((await check(phone)).status, 401);
  assert.equal((await check(laptop)).status, 401);
  assert.equal((await check(other)).status, 200);
  assert.equal((await request(app).post("/auth/logout-all").send({})).status, 401, "needs a session");
});

test("cookies from before stored sessions, for someone else's session, or expired are refused", async () => {
  const legacy = jwt.sign({ id: "alice" }, config.JWT_SECRET, { algorithm: "HS256", expiresIn: "7d" });
  const res = await request(app).get("/auth/check").set("Cookie", `jwt=${legacy}`);
  assert.equal(res.status, 401);
  assert.match(String(res.headers["set-cookie"]), /jwt=;/);

  const bobs = await signIn("bob");
  const { sid } = jwt.decode(bobs.value);
  const forged = jwt.sign({ id: "alice", sid }, config.JWT_SECRET, { algorithm: "HS256", expiresIn: "7d" });
  assert.equal((await request(app).get("/auth/check").set("Cookie", `jwt=${forged}`)).status, 401);

  const old = await signIn("alice");
  store.sessions.get(jwt.decode(old.value).sid).expiresAt = Date.now() - 1;
  assert.equal((await check(old)).status, 401);
  assert.equal(await store.removeExpired() >= 1, true, "the scheduled clean-up deletes it");
});

test("Remember me is carried across the Google round trip in a short-lived cookie", async () => {
  const on = await request(app).get("/auth/google?remember=1");
  assert.match(String(on.headers["set-cookie"]), /oauth_remember=1;.*Max-Age=600.*HttpOnly/i);
  const off = await request(app).get("/auth/google");
  assert.match(String(off.headers["set-cookie"]), /oauth_remember=;/);
});

test("the code check accepts an optional remember flag", async () => {
  const { verifyOtpBody } = await import("../lib/validation.js");
  assert.equal(verifyOtpBody.safeParse({ phone: "+919876543210", otp: "123456", remember: true }).success, true);
  assert.equal(verifyOtpBody.safeParse({ phone: "+919876543210", otp: "123456", remember: "yes" }).success, false);
});
