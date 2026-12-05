import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cid,
  newReview,
  otp,
  phone,
  placeId,
  REVIEW_DOC_SCHEMA,
  REVIEW_TEXT_MAX,
  reviewDocument,
} from "../lib/validation.js";
import { chainId, orgChainId, userChainId } from "../services/chainId.js";

const CID_V0 = "QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn";
const CID_V1 = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
const ORG_ID = "V1StGXR8_Z5jdHi6B-myT";

test("phone accepts E.164 and rejects everything else", () => {
  assert.ok(phone.safeParse("+919876543210").success);
  for (const bad of ["9876543210", "+0123456789", "+91 98765 43210", "", "+1", "+91987654321012345"]) {
    assert.equal(phone.safeParse(bad).success, false, bad);
  }
});

test("otp must be 4-10 digits, anchored", () => {
  assert.ok(otp.safeParse("123456").success);
  assert.equal(otp.safeParse("x123456").success, false);
  assert.equal(otp.safeParse("123").success, false);
});

test("place ids are URL-safe only", () => {
  assert.ok(placeId.safeParse("ChIJN1t_tDeuEmsRUsoyG83frY4").success);
  assert.equal(placeId.safeParse("abc&key=evil").success, false);
});

test("cid accepts v0 and v1, rejects paths and URLs", () => {
  assert.ok(cid.safeParse(CID_V0).success);
  assert.ok(cid.safeParse(CID_V1).success);
  for (const bad of ["../../etc/passwd", "https://evil.example/x", `${CID_V0}/x`, ""]) {
    assert.equal(cid.safeParse(bad).success, false, bad);
  }
});

test("newReview enforces rating, text length, media limits and no extra fields", () => {
  const base = { org: ORG_ID, rating: 4, text: "  Quick service, helpful staff.  " };
  const ok = newReview.safeParse(base);
  assert.ok(ok.success);
  assert.equal(ok.data.text, "Quick service, helpful staff."); // trimmed
  assert.deepEqual(ok.data.images, []);

  assert.equal(newReview.safeParse({ ...base, rating: 0 }).success, false);
  assert.equal(newReview.safeParse({ ...base, rating: 6 }).success, false);
  assert.equal(newReview.safeParse({ ...base, rating: 4.5 }).success, false);
  assert.equal(newReview.safeParse({ ...base, org: "not-an-id" }).success, false);
  assert.equal(newReview.safeParse({ ...base, admin: true }).success, false);
  assert.equal(newReview.safeParse({ ...base, text: "   " }).success, false);
  assert.equal(newReview.safeParse({ ...base, text: "x".repeat(REVIEW_TEXT_MAX + 1) }).success, false);

  const media = { cid: CID_V0, caption: "Front desk" };
  assert.ok(newReview.safeParse({ ...base, images: Array(5).fill(media) }).success);
  assert.equal(newReview.safeParse({ ...base, images: Array(6).fill(media) }).success, false);
  assert.equal(newReview.safeParse({ ...base, images: [{ cid: "../x", caption: "" }] }).success, false);
  assert.equal(newReview.safeParse({ ...base, images: [{ cid: CID_V0, caption: "x".repeat(201) }] }).success, false);
});

test("review documents read back from IPFS are validated", () => {
  const doc = { schema: REVIEW_DOC_SCHEMA, text: "ok", images: [{ cid: CID_V1, caption: "" }] };
  const parsed = reviewDocument.safeParse(doc);
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data.videos, []);
  assert.equal(reviewDocument.safeParse({ ...doc, schema: "other/1" }).success, false);
  assert.equal(reviewDocument.safeParse({ ...doc, images: [{ cid: "javascript:alert(1)" }] }).success, false);
});

test("chain ids are deterministic, 32 chars, base64url, and separated by kind", () => {
  const a = userChainId(ORG_ID);
  assert.equal(a, userChainId(ORG_ID));
  assert.equal(a.length, 32);
  assert.match(a, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(a, orgChainId(ORG_ID));
  assert.notEqual(a, userChainId("V1StGXR8_Z5jdHi6B-myU"));
  assert.throws(() => chainId("admin", ORG_ID));
});

test("nearby query defaults the radius and caps it", async () => {
  const { nearbyQuery } = await import("../lib/validation.js");
  assert.deepEqual(nearbyQuery.parse({ lat: "12.97", lng: "77.59" }), { lat: 12.97, lng: 77.59, radiusKm: 2 });
  assert.equal(nearbyQuery.safeParse({ lat: "12.97", lng: "77.59", radiusKm: "26" }).success, false);
});
