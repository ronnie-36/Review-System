// Review-list paging and the new endpoints' input validation. No DB or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../app.js";
import { pageIndexes } from "../services/chainService.js";

test("pages run newest first and hand back a cursor until the oldest review", () => {
  assert.deepEqual(pageIndexes(25, undefined, 10), { indexes: [24, 23, 22, 21, 20, 19, 18, 17, 16, 15], nextBefore: 15 });
  assert.deepEqual(pageIndexes(25, 15, 10), { indexes: [14, 13, 12, 11, 10, 9, 8, 7, 6, 5], nextBefore: 5 });
  assert.deepEqual(pageIndexes(25, 5, 10), { indexes: [4, 3, 2, 1, 0], nextBefore: null });
  assert.deepEqual(pageIndexes(3, undefined, Infinity), { indexes: [2, 1, 0], nextBefore: null });
  assert.deepEqual(pageIndexes(0, undefined, 10), { indexes: [], nextBefore: null });
  // A cursor beyond the end (stale client) is clamped, never reads past the newest review.
  assert.deepEqual(pageIndexes(3, 99, 2), { indexes: [2, 1], nextBefore: 1 });
});

test("new endpoints reject bad input with 400 before touching the DB or chain", async () => {
  const cases = [
    request(app).get("/org/nearby?lat=91&lng=10"),
    request(app).get("/org/nearby?lat=12&lng=77&radiusKm=500"),
    request(app).get("/org/nearby?lat=abc&lng=77"),
    request(app).get("/org/not-an-id"),
    request(app).get("/review/byorg/V1StGXR8_Z5jdHi6B-myT?limit=0"),
    request(app).get("/review/byorg/V1StGXR8_Z5jdHi6B-myT?limit=500"),
    request(app).get("/review/byorg/V1StGXR8_Z5jdHi6B-myT?before=-1"),
  ];
  for (const res of await Promise.all(cases)) assert.equal(res.status, 400, res.req.path);
});

test("place review lists: star filter and sort are validated", async () => {
  const { orgReviewQuery } = await import("../lib/validation.js");
  assert.deepEqual(orgReviewQuery.parse({}), { limit: 10, sort: "newest", offset: 0 });
  assert.deepEqual(orgReviewQuery.parse({ rating: "1", sort: "lowest", offset: "10" }), { limit: 10, rating: 1, sort: "lowest", offset: 10 });
  for (const bad of [{ rating: "0" }, { rating: "6" }, { sort: "random" }, { offset: "-1" }]) {
    assert.equal(orgReviewQuery.safeParse(bad).success, false, JSON.stringify(bad));
  }
  const responses = await Promise.all([
    request(app).get("/review/byorg/V1StGXR8_Z5jdHi6B-myT?rating=9"),
    request(app).get("/review/byorg/V1StGXR8_Z5jdHi6B-myT?sort=best"),
    request(app).get("/review/breakdown/not-valid!"),
  ]);
  for (const res of responses) assert.equal(res.status, 400);
});
