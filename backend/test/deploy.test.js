// Production pieces: the /api proxy secret and the Solana RPC fallback. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";
import config from "../config/env.js";
import { fallbackFetch } from "../config/solana/main.js";

test("with PROXY_SECRET set, only requests through the site's proxy reach the API", async () => {
  const secret = "s".repeat(40);
  config.PROXY_SECRET = secret;
  try {
    assert.equal((await request(app).get("/health")).status, 200, "health checks still work");
    assert.equal((await request(app).get("/moderation/log")).status, 404, "no header");
    assert.equal((await request(app).get("/moderation/log").set("X-Starstone-Proxy", "wrong")).status, 404);
    assert.equal((await request(app).get("/moderation/log").set("X-Starstone-Proxy", "s".repeat(39) + "t")).status, 404);
    const through = await request(app).get("/auth/check").set("X-Starstone-Proxy", secret);
    assert.equal(through.status, 401, "with the header, requests reach the routes");

    // The visitor's IP from the proxy is what rate limits count: 5 code requests per IP, then 429.
    const sendCode = (ip) =>
      request(app).post("/auth/phone").set("X-Starstone-Proxy", secret).set("X-Starstone-Client-IP", ip).send({ phone: "x" });
    for (let i = 0; i < 5; i++) assert.equal((await sendCode("203.0.113.7")).status, 400);
    assert.equal((await sendCode("203.0.113.7")).status, 429, "the 6th from the same visitor is limited");
    assert.equal((await sendCode("203.0.113.8")).status, 400, "another visitor isn't");
    // Without the secret, the header is ignored (the request doesn't get in at all).
    assert.equal((await request(app).post("/auth/phone").set("X-Starstone-Client-IP", "203.0.113.9").send({})).status, 404);
  } finally {
    delete config.PROXY_SECRET;
  }
});

test("Solana requests fall back to the next RPC when one fails or is rate-limited", async () => {
  const calls = [];
  const responses = { a: () => ({ status: 429 }), b: () => { throw new Error("ECONNREFUSED"); }, c: () => ({ status: 200 }) };
  const fakeFetch = async (url) => {
    calls.push(url);
    return responses[url]();
  };
  const res = await fallbackFetch(["a", "b", "c"], fakeFetch)("a", { method: "POST" });
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ["a", "b", "c"]);

  calls.length = 0;
  assert.equal((await fallbackFetch(["c", "a"], fakeFetch)("c", {})).status, 200);
  assert.deepEqual(calls, ["c"], "a healthy primary is the only one used");

  const allLimited = await fallbackFetch(["a", "a"], fakeFetch)("a", {});
  assert.equal(allLimited.status, 429, "if all are rate-limited, the last answer is returned");
  await assert.rejects(fallbackFetch(["b"], fakeFetch)("b", {}), /ECONNREFUSED/);
});

test("the scheduled job warns when the server wallet is low", async () => {
  const { walletReport } = await import("../scripts/repair-storage.js");
  const [severity, message, fields] = walletReport({ address: "W", sol: 1.5 }, 2);
  assert.equal(severity, "WARNING");
  assert.equal(fields.event, "wallet_low", "the Cloud Monitoring alert matches this field");
  assert.match(message, /1\.500 SOL/);
  assert.equal(walletReport({ address: "W", sol: 14.4 }, 2)[2].event, "wallet_ok");
});
