// Passkeys: request checks that need no database. The full add-and-sign-in flow is checked against a
// real database with a software authenticator (see the PR).
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";
import { challengeOf, providerName } from "../services/passkeyService.js";

const fakeResponse = (challenge) => ({
  id: "abc",
  rawId: "abc",
  type: "public-key",
  response: {
    clientDataJSON: Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: "http://localhost:3000" })).toString("base64url"),
  },
});

test("adding or listing passkeys needs a signed-in account", async () => {
  assert.equal((await request(app).get("/auth/passkey")).status, 401);
  assert.equal((await request(app).post("/auth/passkey/register/options").send({})).status, 401);
  assert.equal((await request(app).post("/auth/passkey/remove").send({ id: "x" })).status, 401);
});

test("sign-in options are for this site, require user verification, and name no accounts", async () => {
  const res = await request(app).post("/auth/passkey/login/options").send({});
  assert.equal(res.status, 200);
  assert.equal(res.body.rpId, "localhost");
  assert.equal(res.body.userVerification, "required");
  assert.deepEqual(res.body.allowCredentials ?? [], [], "the device offers its own passkeys for the site");
  assert.ok(res.body.challenge.length >= 32);
});

test("a sign-in with a challenge we didn't issue (or one already used) is refused", async () => {
  const res = await request(app).post("/auth/passkey/login/verify").send({ response: fakeResponse("not-ours") });
  assert.equal(res.status, 401);
  assert.match(res.body.message, /passkey didn't work/);

  const { challenge } = (await request(app).post("/auth/passkey/login/options").send({})).body;
  const { kv } = await import("../config/redis.js");
  assert.equal(await kv.take(`webauthn:auth:${challenge}`), "1", "issued challenges are stored");
  assert.equal(await kv.take(`webauthn:auth:${challenge}`), null, "and can be taken once");
});

test("malformed passkey responses are rejected before any check", async () => {
  for (const body of [{}, { response: { id: "a" } }, { response: { ...fakeResponse("c"), type: "other" } }]) {
    assert.equal((await request(app).post("/auth/passkey/login/verify").send(body)).status, 400);
  }
});

test("challenges are read from the browser's client data; providers get readable names", () => {
  assert.equal(challengeOf(fakeResponse("xyz")), "xyz");
  assert.equal(challengeOf({ response: { clientDataJSON: "!!" } }), null);
  assert.equal(challengeOf({}), null);
  assert.equal(providerName("ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4"), "Google Password Manager");
  assert.equal(providerName("00000000-0000-0000-0000-000000000000"), "Passkey");
});

test("viewing your passkeys doesn't use up the passkey attempt limit", async () => {
  for (let i = 0; i < 45; i++) await request(app).get("/auth/passkey");
  assert.equal((await request(app).post("/auth/passkey/login/options").send({})).status, 200);
});
