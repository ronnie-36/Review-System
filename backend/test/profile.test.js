// Public profiles: username rules and route validation. No DB or chain needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";
import { authorAddress, username } from "../lib/validation.js";

test("usernames: 3-20 characters, letters first, no posing as Starstone or officials", () => {
  for (const ok of ["ravi", "Ravi_K", "food.lover22", "abc"]) assert.ok(username.safeParse(ok).success, ok);
  assert.equal(username.parse("  Ravi_K "), "ravi_k");
  for (const bad of ["ab", "1ravi", "ravi_", "ra..vi", "ra vi", "a".repeat(21), "starstone_team", "pizza_official", "admin1", "me", "moderator"]) {
    assert.equal(username.safeParse(bad).success, false, bad);
  }
});

test("author addresses are base58", () => {
  assert.ok(authorAddress.safeParse("9xkpaNAkmRK3iGxy22TYxuGSbFc9XTu9F1nN1A3sEgV1").success);
  assert.equal(authorAddress.safeParse("not-an-address!").success, false);
  assert.equal(authorAddress.safeParse("0OIl".repeat(10)).success, false);
});

test("profile routes: signed-in only for your own profile, validation for public ones", async () => {
  assert.equal((await request(app).get("/profile/me")).status, 401);
  assert.equal((await request(app).put("/profile/username").send({ username: "ravi" })).status, 401);
  assert.equal((await request(app).get("/profile/not-valid!")).status, 400);
});

test("reports: narrow reasons only, signed-in only; the public log validates its query", async () => {
  const { reportBody } = await import("../lib/validation.js");
  const review = "59DZA5Xm9xJKR2ycqQCEAjZMAAjt12gLeUJRGx6ubgDc";
  assert.ok(reportBody.safeParse({ review, reason: "personal" }).success);
  assert.equal(reportBody.safeParse({ review, reason: "disagree" }).success, false);
  assert.equal(reportBody.safeParse({ review, reason: "spam", note: "x".repeat(301) }).success, false);
  assert.equal((await request(app).post("/review/report").send({ review, reason: "spam" })).status, 401);
  assert.equal((await request(app).get("/moderation/log?review=not-valid!")).status, 400);
});

test("a hidden review keeps its rating, date and proof but not its content", async () => {
  const { hideContent } = await import("../services/reportService.js");
  const review = { reviewID: "R", rating: 2, time: "t", contentCid: "c", text: "call 98…", images: [{ cid: "x" }], videos: [], audios: [] };
  assert.equal(hideContent(review, undefined), review);
  const hidden = hideContent(review, { reason: "personal", at: "2026-12-05T00:00:00.000Z" });
  assert.deepEqual([hidden.rating, hidden.time, hidden.contentCid, hidden.text, hidden.images.length], [2, "t", "c", "", 0]);
  assert.deepEqual(hidden.hidden, { reason: "personal", label: "Shares someone's personal details", at: "2026-12-05T00:00:00.000Z", contentRemoved: false });
  assert.equal(hideContent(review, { reason: "illegal", at: "x", contentRemoved: true }).hidden.contentRemoved, true);
});

test("admin: only ADMIN_PHONES; the API answers 404 to everyone else", async () => {
  const { isAdmin } = await import("../middleware/auth.js");
  const { default: config } = await import("../config/env.js");
  config.adminPhones.push("+919999900000");
  try {
    assert.equal(isAdmin({ phone: "+919999900000" }), true);
    assert.equal(isAdmin({ phone: "+919999900001" }), false);
    assert.equal(isAdmin({ phone: null }), false);
    assert.equal(isAdmin(undefined), false);
  } finally {
    config.adminPhones.pop();
  }
  assert.equal((await request(app).get("/admin/cases")).status, 404);
  assert.equal((await request(app).get("/admin/counts")).status, 404);
  assert.equal((await request(app).post("/admin/decide").send({})).status, 404);
});

test("admin decisions need a known action and a public note; case lists validate their filters", async () => {
  const { adminCasesQuery, decisionBody } = await import("../lib/validation.js");
  assert.deepEqual(adminCasesQuery.parse({}), { tab: "reports", offset: 0 });
  assert.ok(adminCasesQuery.safeParse({ tab: "decided", action: "keep", sort: "oldest", q: "pizza" }).success);
  assert.equal(adminCasesQuery.safeParse({ tab: "everything" }).success, false);
  assert.equal(adminCasesQuery.safeParse({ reason: "disagree" }).success, false);
  const review = "59DZA5Xm9xJKR2ycqQCEAjZMAAjt12gLeUJRGx6ubgDc";
  assert.ok(decisionBody.safeParse({ review, action: "remove", reason: "personal", note: "Shared a phone number." }).success);
  assert.equal(decisionBody.safeParse({ review, action: "delete", note: "x" }).success, false);
  assert.equal(decisionBody.safeParse({ review, action: "keep", note: "  " }).success, false);
});
