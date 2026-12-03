// Runs against a real Redis when TEST_REDIS_URL is set (e.g. `docker compose up -d redis` and
// TEST_REDIS_URL=redis://127.0.0.1:6380). Skipped otherwise.
const url = process.env.TEST_REDIS_URL;
if (url) process.env.REDIS_URL = url;

import { test, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

const skip = url ? false : "set TEST_REDIS_URL to run against a real Redis";
const { default: app } = await import("../app.js");
const { kv, closeRedis, getRedis } = await import("../config/redis.js");
after(closeRedis);

test("kv: set-if-absent, TTL and sets work against Redis", { skip }, async () => {
  const key = `test:kv:${Date.now()}`;
  assert.equal(await kv.set(key, "a", 30, { onlyIfAbsent: true }), true);
  assert.equal(await kv.set(key, "b", 30, { onlyIfAbsent: true }), false);
  assert.equal(await kv.get(key), "a");
  const ttl = await (await getRedis()).ttl(key);
  assert.ok(ttl > 0 && ttl <= 30);
  await kv.del(key);
  assert.equal(await kv.get(key), null);

  const set = `test:set:${Date.now()}`;
  await kv.addToSet(set, "x");
  await kv.addToSet(set, "x");
  await kv.addToSet(set, "y");
  assert.deepEqual((await kv.setMembers(set)).sort(), ["x", "y"]);
  await kv.removeFromSet(set, "x");
  assert.deepEqual(await kv.setMembers(set), ["y"]);
  await kv.del(set);
});

test("rate limits are counted in Redis (shared by every instance)", { skip }, async () => {
  const redis = await getRedis();
  for (const k of await redis.keys("rl:otp-ip:*")) await redis.del(k);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await request(app).post("/auth/phone").send({ phone: "bad" })).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
  assert.ok((await redis.keys("rl:otp-ip:*")).length > 0, "counter stored in Redis");
  for (const k of await redis.keys("rl:otp-ip:*")) await redis.del(k);
});
