// HTTP-level checks that don't need a database, Twilio, Google or Solana.
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";

test("health check", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: "ok" });
});

test("unknown routes return JSON 404", async () => {
  const res = await request(app).get("/nope");
  assert.equal(res.status, 404);
  assert.equal(res.body.status, "error");
});

test("security headers are set and the framework isn't advertised", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.equal(res.headers["x-powered-by"], undefined);
});

test("CORS allows only the frontend origin, with credentials", async () => {
  const ok = await request(app).get("/health").set("Origin", "http://localhost:3000");
  assert.equal(ok.headers["access-control-allow-origin"], "http://localhost:3000");
  assert.equal(ok.headers["access-control-allow-credentials"], "true");
  const evil = await request(app).get("/health").set("Origin", "https://evil.example");
  assert.notEqual(evil.headers["access-control-allow-origin"], "https://evil.example");
});

test("state-changing requests must be JSON (CSRF guard)", async () => {
  const res = await request(app).post("/auth/logout").type("form").send("a=b");
  assert.equal(res.status, 415);
});

test("auth check without a session returns 401 JSON", async () => {
  const res = await request(app).get("/auth/check");
  assert.equal(res.status, 401);
  assert.equal(res.body.status, "error");
});

test("a tampered session cookie is rejected and cleared", async () => {
  const res = await request(app).get("/auth/check").set("Cookie", "jwt=eyJhbGciOiJub25lIn0.eyJpZCI6IngifQ.");
  assert.equal(res.status, 401);
  assert.match(String(res.headers["set-cookie"]), /jwt=;/);
});

test("logout clears an httpOnly cookie", async () => {
  const res = await request(app).post("/auth/logout").send({});
  assert.equal(res.status, 200);
  assert.match(String(res.headers["set-cookie"]), /jwt=;.*HttpOnly/i);
});

test("writing a review requires login", async () => {
  const res = await request(app).post("/review/add").send({});
  assert.equal(res.status, 401);
});

test("review eligibility requires login", async () => {
  const res = await request(app).get("/review/eligibility/V1StGXR8_Z5jdHi6B-myT");
  assert.equal(res.status, 401);
});

test("my reviews requires login", async () => {
  const res = await request(app).get("/review/byuser");
  assert.equal(res.status, 401);
});

test("invalid input is rejected with 400 before any external call", async () => {
  const cases = [
    request(app).post("/auth/phone/verifyOTP").send({ phone: "+919876543210", otp: "12ab" }),
    request(app).get("/review/byorg/not-a-valid-id"),
    request(app).post("/org/search").send({ place_id: "abc&key=evil" }),
  ];
  for (const res of await Promise.all(cases)) {
    assert.equal(res.status, 400, res.req.path);
    assert.equal(res.body.status, "error");
  }
});

test("malformed JSON gets a 400, not a crash", async () => {
  const res = await request(app).post("/auth/phone").set("Content-Type", "application/json").send("{bad");
  assert.equal(res.status, 400);
});

test("CORS preflight allows the Idempotency-Key header for posting reviews", async () => {
  const res = await request(app)
    .options("/review/add")
    .set("Origin", "http://localhost:3000")
    .set("Access-Control-Request-Method", "POST")
    .set("Access-Control-Request-Headers", "content-type,idempotency-key");
  assert.equal(res.status, 204);
  assert.match(res.headers["access-control-allow-headers"], /idempotency-key/i);
  assert.equal(res.headers["access-control-allow-origin"], "http://localhost:3000");
});
