// IPFS verification, gateway fallback, idempotency keys and upload validation. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import request from "supertest";
import app from "../app.js";
import config from "../config/env.js";
import { onceForKey } from "../lib/idempotency.js";
import { MEDIA_RULES, mediaKindOf, normalizeMime, uploadRequest } from "../lib/validation.js";
import { fetchVerifiedJson, matchesCid, rawCid } from "../services/ipfsService.js";

const enc = (obj) => new TextEncoder().encode(JSON.stringify(obj));

test("rawCid gives a CIDv1 raw sha256 CID and matchesCid detects any change", async () => {
  const bytes = enc({ schema: "starstone.review/1", text: "Great service" });
  const cid = (await rawCid(bytes)).toString();
  assert.match(cid, /^bafkrei[a-z2-7]{52}$/);
  assert.equal(await matchesCid(cid, bytes), true);

  const tampered = enc({ schema: "starstone.review/1", text: "Great service!" });
  assert.equal(await matchesCid(cid, tampered), false);
  // Only raw sha256 CIDs can be verified this way; anything else is rejected.
  assert.equal(await matchesCid("QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn", bytes), false);
  assert.equal(await matchesCid("not-a-cid", bytes), false);
});

test("fetchVerifiedJson skips a gateway serving tampered content and uses the next one", async () => {
  const doc = { schema: "starstone.review/1", text: "The real review", images: [], videos: [], audios: [] };
  const good = enc(doc);
  const cid = (await rawCid(good)).toString();
  const evil = enc({ ...doc, text: "A forged review" });

  const hits = [];
  const serve = (body) =>
    new Promise((resolve) => {
      const s = http.createServer((req, res) => {
        hits.push(s);
        res.end(Buffer.from(body));
      });
      s.listen(0, "127.0.0.1", () => resolve(s));
    });
  const [bad, ok] = await Promise.all([serve(evil), serve(good)]);
  const saved = config.ipfsGateways;
  config.ipfsGateways = [bad, ok].map((s) => `http://127.0.0.1:${s.address().port}/ipfs/`);
  try {
    assert.deepEqual(await fetchVerifiedJson(cid), doc);
    assert.deepEqual(hits, [bad, ok]); // tried in order, tampered one rejected

    // Verified documents are cached by CID (content can't change): no gateway is asked again.
    assert.deepEqual(await fetchVerifiedJson(cid), doc);
    assert.equal(hits.length, 2);

    // A document that fails verification is never cached.
    const forgedCid = (await rawCid(enc({ other: true }))).toString();
    config.ipfsGateways = [config.ipfsGateways[0]]; // only the tampered gateway left
    assert.equal(await fetchVerifiedJson(forgedCid), null);
    assert.equal(await fetchVerifiedJson(forgedCid), null);
    assert.equal(hits.length, 4, "unverifiable content is retried, not cached");
  } finally {
    config.ipfsGateways = saved;
    bad.close();
    ok.close();
  }
});

// Minimal req/res doubles for onceForKey.
const fakeReq = (key, userId = "user-1") => ({ user: { id: userId }, get: (h) => (h === "Idempotency-Key" ? key : undefined) });
const fakeRes = () => {
  const r = { statusCode: null, body: null, headers: {} };
  r.status = (c) => ((r.statusCode = c), r);
  r.set = (k, v) => ((r.headers[k] = v), r);
  r.json = (b) => ((r.body = b), r);
  return r;
};

test("onceForKey runs the work once and replays the result for retries", async () => {
  let runs = 0;
  const work = async () => ({ status: "success", reviewID: `r${++runs}` });
  const key = `k-${Date.now()}-aaaaaaaaaaaa`;

  const first = fakeRes();
  await onceForKey(fakeReq(key), first, "test", work);
  assert.equal(first.statusCode, 201);
  assert.equal(first.body.reviewID, "r1");

  const retry = fakeRes();
  await onceForKey(fakeReq(key), retry, "test", work);
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.headers["Idempotent-Replayed"], "true");
  assert.equal(retry.body.reviewID, "r1");
  assert.equal(runs, 1);

  // Keys are per user: another user's identical key is independent.
  const other = fakeRes();
  await onceForKey(fakeReq(key, "user-2"), other, "test", work);
  assert.equal(other.body.reviewID, "r2");
});

test("onceForKey refuses a concurrent duplicate and releases the key after a failure", async () => {
  const key = `k-${Date.now()}-bbbbbbbbbbbb`;
  let release;
  const slow = onceForKey(fakeReq(key), fakeRes(), "test", () => new Promise((r) => (release = r)));
  await new Promise((r) => setImmediate(r));
  await assert.rejects(onceForKey(fakeReq(key), fakeRes(), "test", async () => ({})), { status: 409 });
  release({ ok: true });
  await slow;

  const failKey = `k-${Date.now()}-cccccccccccc`;
  await assert.rejects(onceForKey(fakeReq(failKey), fakeRes(), "test", async () => { throw new Error("chain down"); }));
  const retry = fakeRes();
  await onceForKey(fakeReq(failKey), retry, "test", async () => ({ ok: "second try" }));
  assert.equal(retry.statusCode, 201);

  await assert.rejects(onceForKey(fakeReq("short"), fakeRes(), "test", async () => ({})), { status: 400 });
  await assert.rejects(onceForKey(fakeReq(undefined), fakeRes(), "test", async () => ({})), { status: 400 });
});

test("upload requests enforce types, sizes and per-kind counts", () => {
  const ok = (files) => uploadRequest.safeParse({ files }).success;
  assert.ok(ok([{ mimeType: "image/jpeg", size: 2_000_000 }, { mimeType: "video/mp4", size: 25 * 1024 * 1024 }]));
  assert.equal(ok([{ mimeType: "video/mp4", size: 31 * 1024 * 1024 }]), false); // 30 MB cap
  assert.equal(ok([{ mimeType: "audio/mpeg", size: 11 * 1024 * 1024 }]), false); // 10 MB cap
  assert.equal(ok([]), false);
  assert.equal(ok([{ mimeType: "application/pdf", size: 1000 }]), false);
  assert.equal(ok([{ mimeType: "image/svg+xml", size: 1000 }]), false); // SVG can carry scripts
  assert.equal(ok([{ mimeType: "image/png", size: 11 * 1024 * 1024 }]), false);
  assert.equal(ok(Array(6).fill({ mimeType: "image/png", size: 1000 })), false);
  assert.ok(ok([...Array(5).fill({ mimeType: "image/png", size: 1000 }), ...Array(5).fill({ mimeType: "audio/mpeg", size: 1000 })]));
});

test("upload links and posting require login", async () => {
  const uploads = await request(app).post("/review/uploads").send({ files: [{ mimeType: "image/png", size: 10 }] });
  assert.equal(uploads.status, 401);
  const add = await request(app).post("/review/add").set("Idempotency-Key", "abcdefghijklmnop").send({});
  assert.equal(add.status, 401);
});

test("media types: browser and Pinata spellings map to the same kind", () => {
  // What Pinata detected for real files (probed 4 Dec 2026), plus common browser spellings.
  const cases = {
    "audio/x-wav": "audios", "audio/wav": "audios", "audio/x-m4a": "audios", "audio/mp4": "audios",
    "audio/ogg; codecs=opus": "audios", "Audio/MPEG": "audios", "audio/mp3": "audios", "audio/webm": "audios",
    "video/mp4": "videos", "video/quicktime": "videos", "video/webm": "videos",
    "image/jpeg": "images", "image/png": "images",
  };
  for (const [mime, kind] of Object.entries(cases)) assert.equal(mediaKindOf(mime), kind, mime);
  for (const mime of ["image/svg+xml", "text/html", "application/pdf", "audio/flac", ""]) {
    assert.equal(mediaKindOf(mime), null, mime);
  }
  assert.equal(normalizeMime(" Audio/OGG ; codecs=opus"), "audio/ogg");
});

test("upload links are signed for the whole family, but never SVG", () => {
  assert.deepEqual(MEDIA_RULES.audios.signTypes, ["audio/*"]);
  assert.deepEqual(MEDIA_RULES.videos.signTypes, ["video/*"]);
  assert.ok(!MEDIA_RULES.images.signTypes.some((t) => t.includes("*") || t.includes("svg")));
  assert.ok(uploadRequest.safeParse({ files: [{ mimeType: "audio/x-m4a", size: 1000 }] }).success);
});
