import crypto from "node:crypto";
import express from "express";
import createError from "http-errors";
import { nanoid } from "nanoid";
import config from "../config/env.js";
import passport from "../middleware/passport.js";
import { clearSessionCookie, isAdmin, requireUser, setSessionCookie } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { otpSendIpLimiter, otpSendPhoneLimiter, otpVerifyLimiter } from "../middleware/rateLimits.js";
import { sendOtpBody, verifyOtpBody } from "../lib/validation.js";
import * as reviewService from "../services/reviewService.js";
import * as userService from "../services/userService.js";
import * as verifyPhoneService from "../services/verifyPhoneService.js";

const router = express.Router();

// The frontend matches on these exact messages.
const ALREADY_HAS_PHONE = "User already has a phone registered.";
const PHONE_EXISTS = "Phone number exists.";

// Google sign-in is protected against login CSRF with the OAuth `state` parameter: a random value
// goes to Google and into a short-lived httpOnly cookie, and the callback only proceeds when the
// two match. (There are no server sessions, so the cookie holds it.) SameSite=Lax still sends the
// cookie on Google's top-level redirect back to us.
const STATE_COOKIE = "oauth_state";
const stateCookieOptions = () => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: "lax",
  path: "/", // the dev proxy serves this route under /api, so don't tie the cookie to one path
  maxAge: 10 * 60 * 1000,
});
const GOOGLE_FAILED = `${config.FRONTEND_LINK}/login?error=google`;

const sameState = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length < 32) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

// @route GET /auth/google -> Google consent screen
router.get("/google", (req, res, next) => {
  const state = crypto.randomBytes(32).toString("base64url");
  res.cookie(STATE_COOKIE, state, stateCookieOptions());
  passport.authenticate("google", { session: false, state })(req, res, next);
});

// @route GET /auth/google/callback
router.get(
  "/google/callback",
  (req, res, next) => {
    const expected = req.cookies?.[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { ...stateCookieOptions(), maxAge: undefined });
    if (!sameState(req.query.state, expected)) return res.redirect(GOOGLE_FAILED);
    next();
  },
  // Any failure (no verified email, a reused or expired code, Google or the database down) goes
  // back to the sign-in page, which says Google sign-in didn't work, instead of an error page.
  (req, res, next) =>
    passport.authenticate("google", { session: false }, (err, user) => {
      if (err) console.error("Google sign-in failed:", err.message);
      if (err || !user) return res.redirect(GOOGLE_FAILED);
      setSessionCookie(res, user.id);
      res.redirect(`${config.FRONTEND_LINK}/${user.phone ? "" : "addphone"}`);
    })(req, res, next)
);

// @route POST /auth/phone {phone} -> sends an OTP
router.post(
  "/phone",
  otpSendIpLimiter,
  validate(sendOtpBody),
  otpSendPhoneLimiter,
  async (req, res) => {
    if (req.user?.phone) {
      return res.status(409).json({ status: "error", message: ALREADY_HAS_PHONE });
    }
    const sent = await verifyPhoneService.sendOTP(req.body.phone);
    if (!sent) throw createError(502, "OTP send failed.");
    res.json({ status: "success", message: "OTP sent successfully" });
  }
);

// @route POST /auth/phone/verifyOTP {phone, otp}
// Logs in (or signs up) by phone, or attaches the phone to a signed-in Google account.
router.post("/phone/verifyOTP", otpVerifyLimiter, validate(verifyOtpBody), async (req, res) => {
  const { phone, otp } = req.body;
  if (req.user?.phone) {
    return res.status(409).json({ status: "error", message: ALREADY_HAS_PHONE });
  }
  if (!(await verifyPhoneService.verifyOTP(phone, otp))) {
    return res.status(401).json({ status: "error", message: "Wrong OTP", error: "The OTP submitted is wrong" });
  }

  const owner = await userService.findByPhone(phone);
  let userId;

  if (!req.user) {
    // Phone login, or sign-up for a new number.
    userId = owner ? owner.id : (await userService.create({ id: nanoid(), phone })).id;
  } else if (!owner) {
    // Google account adding a fresh phone number.
    await userService.setPhone(req.user.id, phone);
    userId = req.user.id;
  } else if (owner.email) {
    // The number belongs to a different full account. Drop this incomplete Google stub.
    await userService.remove(req.user.id);
    clearSessionCookie(res);
    return res.status(401).json({
      status: "error",
      message: PHONE_EXISTS,
      error: "User with this phone already exists!",
    });
  } else {
    // The number belongs to a phone-only account: merge the Google profile into it.
    await userService.mergeGoogleStubInto(req.user, owner);
    userId = owner.id;
  }

  setSessionCookie(res, userId);
  res.json({ status: "success", message: "User Authenticated successfully" });
});

// @route POST /auth/logout
router.post("/logout", (req, res) => {
  clearSessionCookie(res);
  res.json({ status: "success", message: "Logged Out successfully" });
});

// @route GET /auth/check -> the signed-in user's profile, or 401
// authorAddress: the user's public author account (to tell their own reviews apart).
router.get("/check", requireUser({ allowWithoutPhone: true }), async (req, res) => {
  const { address } = await reviewService.getMyProfile(req.user);
  res.json({ ...userService.toPublicProfile(req.user), authorAddress: address, isAdmin: isAdmin(req.user) });
});

export default router;
