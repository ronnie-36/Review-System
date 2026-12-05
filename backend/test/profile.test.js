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
