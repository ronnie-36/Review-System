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

// The JSON document stored on IPFS for each review (re-validated when read back).
export const REVIEW_DOC_SCHEMA = "starstone.review/1";
export const reviewDocument = z.object({
  schema: z.literal(REVIEW_DOC_SCHEMA),
  text: z.string().max(REVIEW_TEXT_MAX),
  images: z.array(media).max(5).default([]),
  videos: z.array(media).max(5).default([]),
  audios: z.array(media).max(5).default([]),
});

export const sendOtpBody = z.object({ phone });
export const verifyOtpBody = z.object({ phone, otp });
export const orgSearchBody = z.object({ place_id: placeId });
