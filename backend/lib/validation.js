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

const media = z.strictObject({ mediaref: cid, caption: cid });
const mediaList = z.array(media).max(5, "At most 5 files of each type").default([]);

export const newReview = z.strictObject({
  org: entityId,
  rating: z.number().int().min(1, "Rating must be 1-5").max(5, "Rating must be 1-5"),
  text: cid,
  images: mediaList,
  videos: mediaList,
  audios: mediaList,
});

export const sendOtpBody = z.object({ phone });
export const verifyOtpBody = z.object({ phone, otp });
export const orgSearchBody = z.object({ place_id: placeId });
