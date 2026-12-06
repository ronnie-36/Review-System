// Request validation schemas. Everything that reaches a service has passed through one of these.
import { z } from "zod";

// nanoid() default: 21 chars from A-Za-z0-9_-
export const entityId = z.string().regex(/^[A-Za-z0-9_-]{21}$/, "Invalid id");

// Google place IDs are URL-safe strings (e.g. "ChIJN1t_tDeuEmsRUsoyG83frY4").
export const placeId = z.string().regex(/^[A-Za-z0-9_-]{10,512}$/, "Invalid place id");

// E.164: "+" then country code and number, 7-15 digits total.
export const phone = z.string().trim().regex(/^\+[1-9]\d{6,14}$/, "Enter the phone number in international format, e.g. +919876543210");

// Twilio Verify codes are 4-10 digits (6 by default).
export const otp = z.string().trim().regex(/^\d{4,10}$/, "The code should be 4-10 digits");

// IPFS CIDv0 (Qm..., base58btc) or CIDv1 (b..., base32). Max 64 chars to fit the on-chain field.
export const cid = z
  .string()
  .regex(/^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,63})$/, "Invalid IPFS content id");

export const REVIEW_TEXT_MAX = 1000;
export const CAPTION_MAX = 200;

// Media files are uploaded to IPFS first; the review references them by CID.
const media = z.strictObject({
  cid,
  caption: z.string().trim().max(CAPTION_MAX, `Captions can be at most ${CAPTION_MAX} characters`).default(""),
});
const mediaList = z.array(media).max(5, "At most 5 files of each type").default([]);

// POST /review/add. The server turns this into a review document, pins it to IPFS, and writes
// the document's CID on-chain.
export const newReview = z.strictObject({
  org: entityId,
  rating: z.number().int().min(1, "Rating must be 1-5").max(5, "Rating must be 1-5"),
  text: z
    .string()
    .trim()
    .min(1, "Review text cannot be empty")
    .max(REVIEW_TEXT_MAX, `Review text can be at most ${REVIEW_TEXT_MAX} characters`),
  images: mediaList,
  videos: mediaList,
  audios: mediaList,
});

// POST /review/check: the text of a review about to be posted, checked before media uploads.
export const reviewTextCheck = z.strictObject({
  text: z.string().max(REVIEW_TEXT_MAX).default(""),
  captions: z.array(z.string().max(CAPTION_MAX)).max(15).default([]),
});

// The JSON document stored on IPFS for each review (re-validated when read back).
export const REVIEW_DOC_SCHEMA = "starstone.review/1";
export const reviewDocument = z.object({
  schema: z.literal(REVIEW_DOC_SCHEMA),
  text: z.string().max(REVIEW_TEXT_MAX),
  images: z.array(media).max(5).default([]),
  videos: z.array(media).max(5).default([]),
  audios: z.array(media).max(5).default([]),
});

// Media accepted for upload, per kind.
//  - types: every MIME name we accept for the kind. Browsers and Pinata (which detects the type
//    from the file's contents) don't always agree on names, e.g. WAV is "audio/wav" in Chrome but
//    "audio/x-wav" to Pinata, and M4A is "audio/x-m4a" or "audio/mp4". Compared after
//    normalizeMime() (lowercase, parameters like "; codecs=opus" removed).
//  - signTypes: what a signed upload link allows. Pinata matches its detected type against these
//    (wildcards stay within the family: "audio/*" rejects a video). Images stay explicit so SVG,
//    which can carry scripts, is never accepted.
export const MEDIA_RULES = {
  images: {
    types: ["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp", "image/gif"],
    signTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    maxBytes: 10 * 1024 * 1024,
  },
  videos: {
    types: ["video/mp4", "video/webm", "video/quicktime"],
    signTypes: ["video/*"],
    maxBytes: 30 * 1024 * 1024, // the frontend also limits videos to 60 seconds
  },
  audios: {
    types: [
      "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac",
      "audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave",
    ],
    signTypes: ["audio/*"],
    maxBytes: 10 * 1024 * 1024,
  },
};
export const MEDIA_PER_KIND = 5;

/** "Audio/OGG; codecs=opus" -> "audio/ogg" */
export const normalizeMime = (mimeType) => String(mimeType ?? "").split(";")[0].trim().toLowerCase();

const kindOf = (mimeType) => {
  const mime = normalizeMime(mimeType);
  return Object.keys(MEDIA_RULES).find((kind) => MEDIA_RULES[kind].types.includes(mime)) ?? null;
};
export { kindOf as mediaKindOf };

// POST /review/uploads: the browser describes the files it wants to upload, and gets one
// signed upload link per file.
export const uploadRequest = z
  .strictObject({
    files: z
      .array(
        z.strictObject({
          mimeType: z.string().refine((t) => kindOf(t) !== null, "That file type isn't supported"),
          size: z.number().int().positive(),
        })
      )
      .min(1)
      .max(MEDIA_PER_KIND * 3),
  })
  .superRefine(({ files }, ctx) => {
    const counts = {};
    files.forEach((file, i) => {
      const kind = kindOf(file.mimeType);
      if (!kind) return;
      counts[kind] = (counts[kind] ?? 0) + 1;
      if (file.size > MEDIA_RULES[kind].maxBytes) {
        ctx.addIssue({
          code: "custom",
          path: ["files", i, "size"],
          message: `${kind.slice(0, -1)} files can be at most ${MEDIA_RULES[kind].maxBytes / 1024 / 1024} MB`,
        });
      }
    });
    for (const [kind, n] of Object.entries(counts)) {
      if (n > MEDIA_PER_KIND) ctx.addIssue({ code: "custom", path: ["files"], message: `At most ${MEDIA_PER_KIND} ${kind} per review` });
    }
  });

// Idempotency-Key header on POST /review/add: a random id the browser makes per submission.
export const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Invalid Idempotency-Key header");

// ?limit=10&before=N on review lists (before = the nextBefore cursor from the previous page).
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  before: z.coerce.number().int().min(1).optional(),
});

// A place's review list: pageQuery plus an optional star filter and sort. Filtered or re-sorted
// lists use `offset` (from nextOffset) instead of `before`.
export const REVIEW_SORTS = ["newest", "oldest", "highest", "lowest"];
export const orgReviewQuery = pageQuery.extend({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  sort: z.enum(REVIEW_SORTS).default("newest"),
  offset: z.coerce.number().int().min(0).default(0),
});

// ?lat=..&lng=..&radiusKm=.. for places near a point.
export const nearbyQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().positive().max(25).default(2),
});

export const sendOtpBody = z.object({ phone });
export const verifyOtpBody = z.object({ phone, otp, remember: z.boolean().optional() });

// Passkeys: the browser's WebAuthn response (checked in full by @simplewebauthn/server).
const webauthnResponse = z.looseObject({
  id: z.string().min(1).max(1024),
  rawId: z.string().min(1).max(1024),
  type: z.literal("public-key"),
  response: z.looseObject({ clientDataJSON: z.string().max(10_000) }),
});
export const passkeyRegisterBody = z.object({ response: webauthnResponse });
export const passkeyLoginBody = z.object({ response: webauthnResponse, remember: z.boolean().optional() });
export const passkeyRemoveBody = z.object({ id: z.string().min(1).max(1024) });
export const orgSearchBody = z.object({ place_id: placeId });

// Public usernames: 3-20 characters, lowercase letters, digits, dots and underscores; starts with
// a letter, doesn't end with a dot or underscore. Words that would let someone pose as Starstone
// or as a place's official account are refused.
const RESERVED_USERNAME = /admin|starstone|official|support|moderat|staff|verified|^(?:help|team|root|system|api|www|me|null|undefined|anonymous|mod)$/;
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9._]{1,18}[a-z0-9]$/, "Use 3-20 letters, numbers, dots or underscores, starting with a letter")
  .refine((u) => !/[._]{2}/.test(u), "Dots and underscores can't be next to each other")
  .refine((u) => !RESERVED_USERNAME.test(u), "That username isn't available");
export const usernameBody = z.strictObject({ username: username.nullable() });
// A public author address (base58 Solana address).
export const authorAddress = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Invalid address");

// --- Reports ------------------------------------------------------------------------------------
// The only reasons a review can be hidden. Disagreeing with a review, or it being negative, is not
// one of them. Kept in sync with frontend/src/lib/reports.js (a test checks).
export const REPORT_REASONS = {
  personal: "Shares someone's personal details",
  sexual: "Sexual content",
  hate: "Hate, harassment or threats",
  illegal: "Illegal content",
  spam: "Spam or not about this place",
};
export const reportReason = z.enum(Object.keys(REPORT_REASONS), { message: "Choose a reason" });
// POST /review/report
export const reportBody = z.strictObject({
  review: authorAddress, // an on-chain address, same format
  reason: reportReason,
  note: z.string().trim().max(300, "Keep the note under 300 characters").default(""),
});
// POST /admin/decide. The note is public.
export const decisionBody = z.strictObject({
  review: authorAddress,
  action: z.enum(["hide", "restore", "keep", "remove"]),
  reason: reportReason.optional(),
  note: z.string().trim().min(1, "Write a public note explaining the decision").max(500, "Keep the note under 500 characters"),
});
// GET /admin/cases
export const adminCasesQuery = z.object({
  tab: z.enum(["reports", "hidden", "decided"]).default("reports"),
  q: z.string().trim().max(100).optional(),
  reason: reportReason.optional(),
  action: z.enum(["hide", "restore", "keep", "remove"]).optional(),
  org: entityId.optional(),
  sort: z.enum(["newest", "oldest", "mostReported", "waitingLongest"]).optional(),
  offset: z.coerce.number().int().min(0).default(0),
});
