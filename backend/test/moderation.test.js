// Content checks: personal details, Google text moderation, SafeSearch, video frames. No network:
// fetch and the frame grabber are replaced.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import config from "../config/env.js";
import {
  checkMedia, checkText, findPersonalDetails, frameCount, frameTimes, judgeSafeSearch, setFrameGrabber,
} from "../services/moderationService.js";

const realFetch = globalThis.fetch;
const saved = { ...config };
afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(config, saved);
  setFrameGrabber(null);
});

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const status = async (promise) => {
  try {
    await promise;
    return 200;
  } catch (err) {
    return err.status;
  }
};

test("personal details are found in common spellings", () => {
  for (const [text, what] of [
    ["call me on 98765 43210", "a phone number"],
    ["+91-9876543210 is the manager", "a phone number"],
    ["number 09876543210", "a phone number"],
    ["UK office +44 20 7946 0958", "a phone number"],
    ["mail a.b+c@example.co.in", "an email address"],
    ["aadhaar 2345 6789 0123", "an ID number"],
    ["PAN ABCDE1234F", "an ID number"],
  ]) assert.equal(findPersonalDetails(text), what, text);
  for (const text of [
    "Paid 1,200 for 2 pizzas in 2026",
    "Open 9 to 5, token 4521, waited 45 minutes",
    "Room 302, floor 3, 4.5 stars would be fair",
  ]) assert.equal(findPersonalDetails(text), null, text);
});

test("checkText refuses personal details even with moderation off, without calling Google", async () => {
  config.MODERATION_TEXT = "off";
  globalThis.fetch = () => assert.fail("no network expected");
  assert.equal(await status(checkText(["Great food", "ask for 9876543210"])), 422);
  assert.equal(await status(checkText(["Great food, slow service"])), 200);
});

test("checkText with Google refuses sexual or hateful text but allows harsh criticism", async () => {
  config.MODERATION_TEXT = "google";
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url, init };
    const text = JSON.parse(init.body).document.content;
    return jsonResponse({
      moderationCategories: text.includes("bad")
        ? [{ name: "Derogatory", confidence: 0.93 }]
        : [{ name: "Toxic", confidence: 0.95 }, { name: "Insult", confidence: 0.9 }],
    });
  };
  assert.equal(await status(checkText(["the staff were useless idiots"])), 200);
  assert.match(sent.url, /moderateText$/);
  assert.equal(sent.init.headers["X-Goog-Api-Key"], config.GOOGLE_API_KEY); // key in a header, not the URL
  const err = await checkText(["something bad"]).catch((e) => e);
  assert.equal(err.status, 422);
  assert.match(err.message, /hateful language/);
});

test("checkText fails closed when the provider is down", async () => {
  config.MODERATION_TEXT = "google";
  globalThis.fetch = async () => jsonResponse({ error: "boom" }, 500);
  assert.equal(await status(checkText(["fine text"])), 503);
  globalThis.fetch = async () => {
    throw new TypeError("network");
  };
  assert.equal(await status(checkText(["fine text"])), 503);
});

test("SafeSearch thresholds", () => {
  assert.equal(judgeSafeSearch({ adult: "LIKELY" }), "sexual content");
  assert.equal(judgeSafeSearch({ adult: "POSSIBLE", racy: "LIKELY", violence: "LIKELY" }), null);
  assert.equal(judgeSafeSearch({ violence: "VERY_LIKELY" }), "graphic violence");
  assert.equal(judgeSafeSearch(undefined), null);
});

test("video frames: 2-4 random times inside the video, never at the very ends", () => {
  assert.equal(frameCount(5), 2);
  assert.equal(frameCount(40), 3);
  assert.equal(frameCount(60), 4);
  for (const r of [0, 0.5, 0.999]) {
    const times = frameTimes(60, 4, () => r);
    assert.equal(times.length, 4);
    assert.ok(times.every((t) => t >= 3 && t <= 57), String(times));
  }
});

test("checkMedia: images and video frames go to SafeSearch only when switched on", async () => {
  const review = { images: [{ cid: "bafyimage" }], videos: [{ cid: "bafyvideo" }] };
  config.MODERATION_IMAGES = "off";
  config.MODERATION_VIDEOS = "off";
  globalThis.fetch = () => assert.fail("no checks while off");
  setFrameGrabber(() => assert.fail("no frames while off"));
  assert.equal(await status(checkMedia(review)), 200);

  config.MODERATION_IMAGES = "google";
  config.MODERATION_VIDEOS = "google";
  const requests = [];
  let grabbed;
  setFrameGrabber(async (url) => {
    grabbed = url;
    return [Buffer.from("frame1"), Buffer.from("frame2")];
  });
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body.requests);
    const explicit = body.requests.some((r) => r.image.content === Buffer.from("frame2").toString("base64"));
    return jsonResponse({ responses: body.requests.map(() => ({ safeSearchAnnotation: { adult: explicit ? "VERY_LIKELY" : "VERY_UNLIKELY" } })) });
  };
  const err = await checkMedia(review).catch((e) => e);
  assert.equal(err?.status, 422);
  assert.match(grabbed, /bafyvideo$/);
  assert.ok(requests.some((r) => r[0].image.source?.imageUri?.endsWith("bafyimage")));

  setFrameGrabber(async () => {
    throw new Error("ffmpeg missing");
  });
  assert.equal(await status(checkMedia({ videos: [{ cid: "bafyvideo" }] })), 503);
});
