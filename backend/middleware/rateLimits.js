// Rate limits. In-memory, so each server instance counts separately; with several Cloud Run
// instances the effective limit is a multiple of these. Twilio Verify adds its own per-number
// limits on top, and geo permissions + OTP_ALLOWED_PREFIXES limit SMS-pumping exposure.
import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const limiter = (windowMinutes, limit, message, keyGenerator) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator,
    handler: (req, res) => res.status(429).json({ status: "error", message }),
  });

const byIp = (req) => ipKeyGenerator(req.ip);

const TRY_LATER = "Too many requests. Please wait a few minutes and try again.";

export const apiLimiter = limiter(15, 600, TRY_LATER);

// OTP sends cost money per message: limit per client IP and per destination number.
export const otpSendIpLimiter = limiter(15, 5, "Too many codes requested. Try again in 15 minutes.");
export const otpSendPhoneLimiter = limiter(
  60,
  3,
  "Too many codes sent to this number. Try again in an hour.",
  (req) => (typeof req.body?.phone === "string" ? `phone:${req.body.phone.trim()}` : byIp(req))
);
export const otpVerifyLimiter = limiter(15, 10, "Too many attempts. Try again in 15 minutes.");

// Looking up a new place calls the (paid) Google Places API.
export const orgSearchLimiter = limiter(15, 60, TRY_LATER);

// Each review is a Solana transaction paid by the server wallet.
export const reviewWriteLimiter = limiter(
  60,
  10,
  "You've posted a lot of reviews recently. Try again in an hour.",
  (req) => (req.user ? `user:${req.user.id}` : byIp(req))
);
