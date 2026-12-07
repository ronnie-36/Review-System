// Rate limits. With REDIS_URL the counters live in Redis and are shared by every server instance.
// Without it (local dev, tests) each process counts on its own.
//
// If Redis is unreachable, limits that guard spending (OTP SMS, on-chain writes, uploads) refuse
// requests (failClosed); the general limits let requests through so the site stays up.
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { getRedis, usingRedis } from "../config/redis.js";

const redisStore = (name) =>
  new RedisStore({
    prefix: `rl:${name}:`,
    sendCommand: async (...args) => (await getRedis()).sendCommand(args),
  });

const limiter = ({ name, windowMinutes, limit, message, keyGenerator, failClosed = false, skipFailedRequests = false }) =>
  rateLimit({
    skipFailedRequests, // true: refused requests (4xx/5xx) don't use up the limit
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator,
    store: usingRedis() ? redisStore(name) : undefined,
    passOnStoreError: !failClosed,
    handler: (req, res) => res.status(429).json({ status: "error", message }),
  });

const byIp = (req) => ipKeyGenerator(req.ip);
const byUserOrIp = (req) => (req.user ? `user:${req.user.id}` : byIp(req));

const TRY_LATER = "Too many requests. Please wait a few minutes and try again.";

export const apiLimiter = limiter({ name: "api", windowMinutes: 15, limit: 600, message: TRY_LATER });

// OTP sends cost money per message: limit per client IP and per destination number.
export const otpSendIpLimiter = limiter({
  name: "otp-ip",
  windowMinutes: 15,
  limit: 5,
  message: "Too many codes requested. Try again in 15 minutes.",
  failClosed: true,
});
export const otpSendPhoneLimiter = limiter({
  name: "otp-phone",
  windowMinutes: 60,
  limit: 5,
  message: "Too many codes sent to this number. Try again in an hour.",
  keyGenerator: (req) => (typeof req.body?.phone === "string" ? `phone:${req.body.phone.trim()}` : byIp(req)),
  failClosed: true,
});
export const otpVerifyLimiter = limiter({
  name: "otp-verify",
  windowMinutes: 15,
  limit: 10,
  message: "Too many attempts. Try again in 15 minutes.",
  failClosed: true,
});

// Looking up a new place calls the (paid) Google Places API.
export const orgSearchLimiter = limiter({ name: "org", windowMinutes: 15, limit: 60, message: TRY_LATER });

// Each review is a Solana transaction paid by the server wallet.
export const reviewWriteLimiter = limiter({
  name: "review",
  windowMinutes: 60,
  limit: 10,
  message: "You've posted a lot of reviews recently. Try again in an hour.",
  keyGenerator: byUserOrIp,
  failClosed: true,
});

// Upload links let the browser store files in our Pinata account.
export const uploadLimiter = limiter({
  name: "upload",
  windowMinutes: 60,
  limit: 30,
  message: "Too many uploads recently. Try again in an hour.",
  keyGenerator: byUserOrIp,
  failClosed: true,
});

// Content checks before uploading (POST /review/check); the text check is a paid API past its
// free tier.
export const contentCheckLimiter = limiter({
  name: "check",
  windowMinutes: 15,
  limit: 60,
  message: TRY_LATER,
  keyGenerator: byUserOrIp,
  failClosed: true,
});

// Reports (POST /review/report): 20 accepted reports an hour per person; enough for real use, not
// for flooding the queue.
export const reportLimiter = limiter({
  name: "report",
  windowMinutes: 60,
  limit: 20,
  message: "You've sent a lot of reports recently. Try again in an hour.",
  keyGenerator: byUserOrIp,
  skipFailedRequests: true, // e.g. "you can't report your own review" doesn't count
});

// Passkey sign-in and setup: each try is two requests (options, then the check). No cost, but
// each check is a database lookup and a signature check.
export const passkeyLimiter = limiter({
  name: "passkey",
  windowMinutes: 15,
  limit: 40,
  message: "Too many attempts. Try again in 15 minutes.",
});
