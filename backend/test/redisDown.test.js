// What happens when Redis is configured but unreachable: general traffic keeps working (fail
// open), anything that spends money is refused (fail closed). Uses a port nothing listens on.
process.env.REDIS_URL = "redis://127.0.0.1:1";

import { test, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

const { default: app } = await import("../app.js");
const { closeRedis } = await import("../config/redis.js");
after(closeRedis);

test("general routes keep working when Redis is down (fail open)", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
});

test("OTP sends are refused when Redis is down (fail closed)", async () => {
  const res = await request(app).post("/auth/phone").send({ phone: "+919876543210" });
  assert.equal(res.status, 503);
  assert.equal(res.body.status, "error");
});
