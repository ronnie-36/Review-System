// Media backup via Filebase pin-by-CID, and the repair queue. Uses a local mock of the IPFS
// Pinning Service API; the queue uses the in-memory kv (no REDIS_URL in tests).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import config from "../config/env.js";
import { kv } from "../config/redis.js";
import { backUpMedia, processReplicationQueue } from "../services/ipfsService.js";

const CID = "bafkreigectgq4icn5f2pon2ty7ri25ry46zwsg5ywgrlvnvslo375v6oo4";
const requests = [];
let respondWith = 202;

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body && JSON.parse(body) });
    res.writeHead(respondWith, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ requestid: "r1", status: "queued" }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
config.FILEBASE_PINNING_API = `http://127.0.0.1:${server.address().port}/v1/ipfs`;
after(() => server.close());

const queued = async () => kv.setMembers("ipfs:replicate");

test("media backup is off by default: no request is made", async () => {
  assert.equal(config.MEDIA_BACKUP, "off");
  await backUpMedia([CID]);
  assert.equal(requests.length, 0);
  assert.deepEqual(await queued(), []);
});

test("when on, media is pinned by CID with the Pinning Service API", async () => {
  config.MEDIA_BACKUP = "filebase-pin";
  try {
    await backUpMedia([CID]);
    assert.equal(requests.length, 1);
    const [r] = requests;
    assert.equal(r.method, "POST");
    assert.equal(r.url, "/v1/ipfs/pins");
    const token = Buffer.from(`${config.FILEBASE_KEY}:${config.FILEBASE_SECRET}:${config.FILEBASE_BUCKET}`).toString("base64");
    assert.equal(r.auth, `Bearer ${token}`);
    assert.deepEqual(r.body, { cid: CID, name: `media-${CID}` });
  } finally {
    config.MEDIA_BACKUP = "off";
    requests.length = 0;
  }
});

test("a failed media backup is queued, kept while backup is off, and cleared once it works", async () => {
  config.MEDIA_BACKUP = "filebase-pin";
  respondWith = 403; // e.g. "requires a paid account"
  await backUpMedia([CID]);
  assert.deepEqual(await queued(), [`media:filebase:${CID}`]);

  config.MEDIA_BACKUP = "off";
  assert.deepEqual(await processReplicationQueue(), { done: 0, failed: 0, skipped: 1 });
  assert.deepEqual(await queued(), [`media:filebase:${CID}`]);

  config.MEDIA_BACKUP = "filebase-pin";
  respondWith = 202;
  assert.deepEqual(await processReplicationQueue(), { done: 1, failed: 0, skipped: 0 });
  assert.deepEqual(await queued(), []);
  config.MEDIA_BACKUP = "off";
  requests.length = 0;
});

test("only one repair run at a time", async () => {
  config.MEDIA_BACKUP = "filebase-pin";
  await kv.addToSet("ipfs:replicate", `media:filebase:${CID}`);
  const [a, b] = await Promise.all([processReplicationQueue(), processReplicationQueue()]);
  assert.equal(a.done + b.done, 1, "the item is repaired exactly once");
  assert.ok([a, b].some((r) => r.done === 0 && r.failed === 0 && r.skipped === 0), "the second run backs off");
  assert.equal(requests.length, 1);
  config.MEDIA_BACKUP = "off";
});
