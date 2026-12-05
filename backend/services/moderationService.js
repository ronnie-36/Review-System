// Content checks before anything is recorded. Reviews are permanent (on-chain + IPFS), so content
// that breaks the rules has to be caught here, not cleaned up later.
//
// - Personal details (phone numbers, emails, ID numbers): always, locally, free.
// - Text: Cloud Natural Language moderateText, when MODERATION_TEXT=google.
// - Photos: Cloud Vision SafeSearch, when MODERATION_IMAGES=google.
// - Videos: a few frames at random times (picked here, so they can't be predicted) through
//   SafeSearch, when MODERATION_VIDEOS=google. Frames are read straight from the gateway by
//   ffmpeg (HTTP range requests), so whole videos aren't downloaded.
//
// When a check is on and its provider fails, posting is refused (fails closed): a review can't be
// taken back once recorded.
import { spawn } from "node:child_process";
import createError from "http-errors";
import config from "../config/env.js";
import { gatewayUrls } from "./ipfsService.js";

const apiKey = () => config.GOOGLE_MODERATION_API_KEY ?? config.GOOGLE_API_KEY;
const UNAVAILABLE = "We couldn't check your review right now. Please try again in a minute.";

const refuse = (what) =>
  createError(422, `We can't post this: it seems to contain ${what}. Please change it and try again.`);

// --- Personal details ---------------------------------------------------------------------------

const PERSONAL = [
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/, "an email address"],
  // Indian mobiles (optionally +91 / 0), with spaces or dashes anywhere.
  [/(?<![\d+])(?:(?:\+|00)\s?91[\s-]?|0)?[6-9](?:[\s-]?\d){9}(?!\d)/, "a phone number"],
  // Other international numbers written with a + and at least 8 digits.
  [/\+\s?\d(?:[\s-]?\d){7,13}(?!\d)/, "a phone number"],
  // Aadhaar: 12 digits, often in groups of 4.
  [/(?<!\d)[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/, "an ID number"],
  // PAN: ABCDE1234F.
  [/\b[A-Z]{5}\d{4}[A-Z]\b/, "an ID number"],
];

/** Phone numbers, emails and ID numbers in public text. Returns what was found, or null. */
export function findPersonalDetails(text) {
  for (const [pattern, what] of PERSONAL) if (pattern.test(text)) return what;
  return null;
}

// --- Text ---------------------------------------------------------------------------------------

// moderateText categories we refuse, with the confidence needed. Criticism, insults and swearing
// are allowed: honest negative reviews often use them.
const TEXT_LIMITS = {
  Sexual: [0.7, "sexual content"],
  Derogatory: [0.8, "hateful language"],
  Violent: [0.9, "threats or violent content"],
};

async function googleModerateText(text) {
  let res;
  try {
    res = await fetch("https://language.googleapis.com/v2/documents:moderateText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey() },
      body: JSON.stringify({ document: { type: "PLAIN_TEXT", content: text } }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (err) {
    throw createError(503, UNAVAILABLE, { cause: err });
  }
  if (!res.ok) {
    console.error("moderateText failed:", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw createError(503, UNAVAILABLE);
  }
  const { moderationCategories = [] } = await res.json();
  for (const { name, confidence } of moderationCategories) {
    const limit = TEXT_LIMITS[name];
    if (limit && confidence >= limit[0]) return limit[1];
  }
  return null;
}

/**
 * Checks public text (a review and its captions, or a username). Throws a 422 for the person to
 * fix, or a 503 when the check is on but unavailable.
 */
export async function checkText(parts) {
  const texts = parts.map((t) => String(t ?? "").trim()).filter(Boolean);
  for (const text of texts) {
    const found = findPersonalDetails(text);
    if (found) {
      throw createError(
        422,
        `It looks like this includes ${found}. Reviews are public and permanent, so please leave out personal details.`
      );
    }
  }
  if (config.MODERATION_TEXT !== "google" || texts.length === 0) return;
  const found = await googleModerateText(texts.join("\n\n"));
  if (found) throw refuse(found);
}

// --- Photos and video frames --------------------------------------------------------------------

const LIKELIHOOD = ["UNKNOWN", "VERY_UNLIKELY", "UNLIKELY", "POSSIBLE", "LIKELY", "VERY_LIKELY"];
const IMAGE_LIMITS = [
  ["adult", "LIKELY", "sexual content"],
  ["violence", "VERY_LIKELY", "graphic violence"],
  ["racy", "VERY_LIKELY", "sexual content"],
];

/** What a SafeSearch annotation shows that we refuse, or null. Exported for tests. */
export function judgeSafeSearch(annotation = {}) {
  for (const [field, min, what] of IMAGE_LIMITS) {
    if (LIKELIHOOD.indexOf(annotation[field]) >= LIKELIHOOD.indexOf(min)) return what;
  }
  return null;
}

/** SafeSearch for images ({ imageUri } or { content: base64 }), 16 per request (Vision's limit). */
async function safeSearch(images) {
  for (let i = 0; i < images.length; i += 16) {
    const found = await safeSearchBatch(images.slice(i, i + 16));
    if (found) return found;
  }
  return null;
}

async function safeSearchBatch(images) {
  let res;
  try {
    res = await fetch("https://vision.googleapis.com/v1/images:annotate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey() },
      body: JSON.stringify({
        requests: images.map((image) => ({
          image: image.content ? { content: image.content } : { source: { imageUri: image.imageUri } },
          features: [{ type: "SAFE_SEARCH_DETECTION" }],
        })),
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw createError(503, UNAVAILABLE, { cause: err });
  }
  if (!res.ok) {
    console.error("SafeSearch failed:", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw createError(503, UNAVAILABLE);
  }
  const { responses = [] } = await res.json();
  for (const r of responses) {
    if (r.error) {
      console.error("SafeSearch image error:", r.error.message);
      throw createError(503, UNAVAILABLE);
    }
    const found = judgeSafeSearch(r.safeSearchAnnotation);
    if (found) return found;
  }
  return null;
}

/** Runs a command and returns its stdout as a Buffer (stderr is kept for errors). */
function run(command, args, { timeout = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`${command} exited with ${code}: ${err.trim().split("\n").pop()}`));
    });
  });
}

/** How many frames to check: one per 15 s, at least 2, at most 4. */
export const frameCount = (seconds) => Math.min(4, Math.max(2, Math.ceil(seconds / 15)));

/** Random times inside the video (not the first or last 5%), sorted. */
export function frameTimes(seconds, count = frameCount(seconds), random = Math.random) {
  const start = seconds * 0.05;
  const span = seconds * 0.9;
  return Array.from({ length: count }, (_, i) => start + (span * (i + random())) / count).sort((a, b) => a - b);
}

/** Default frame grabber: ffprobe for the length, ffmpeg for JPEG frames (640 px wide). */
async function grabFrames(url) {
  const probe = await run(config.FFPROBE_PATH, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", url]);
  const seconds = Number.parseFloat(probe.toString());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("Couldn't read the video's length");
  return Promise.all(
    frameTimes(seconds).map((t) =>
      run(config.FFMPEG_PATH, [
        "-v", "error", "-ss", t.toFixed(2), "-i", url, "-frames:v", "1",
        "-vf", "scale=640:-2", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1",
      ])
    )
  );
}

// Swappable in tests.
let frameGrabber = grabFrames;
export const setFrameGrabber = (fn) => {
  frameGrabber = fn ?? grabFrames;
};

/**
 * Checks a review's photos and videos (already confirmed to be ours by reviewService). Throws a
 * 422 for content we refuse, a 503 when a check is on but can't run.
 */
export async function checkMedia({ images = [], videos = [] }) {
  const checks = [];
  if (config.MODERATION_IMAGES === "google" && images.length) {
    checks.push(safeSearch(images.map((m) => ({ imageUri: gatewayUrls(m.cid)[0] }))));
  }
  if (config.MODERATION_VIDEOS === "google" && videos.length) {
    checks.push(
      (async () => {
        let frames;
        try {
          frames = (await Promise.all(videos.map((m) => frameGrabber(gatewayUrls(m.cid)[0])))).flat();
        } catch (err) {
          console.error("Video frame check failed:", err.message);
          throw createError(503, "We couldn't check your video right now. Please try again in a minute.");
        }
        return safeSearch(frames.map((f) => ({ content: f.toString("base64") })));
      })()
    );
  }
  const found = (await Promise.all(checks)).find(Boolean);
  if (found) throw refuse(found);
}
