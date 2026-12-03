// Separate file = separate process, so the in-memory limiter starts empty.
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";

test("OTP sends are limited per client, even for invalid numbers", async () => {
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const res = await request(app).post("/auth/phone").send({ phone: "not-a-number" });
    statuses.push(res.status);
  }
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});
