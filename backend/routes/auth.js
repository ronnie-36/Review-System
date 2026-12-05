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

// @route GET /auth/google -> Google consent screen
router.get("/google", passport.authenticate("google", { session: false }));

// @route GET /auth/google/callback
router.get(
  "/google/callback",
  passport.authenticate("google", {
    session: false,
    failureRedirect: `${config.FRONTEND_LINK}/login?error=google`,
  }),
  (req, res) => {
    setSessionCookie(res, req.user.id);
    res.redirect(`${config.FRONTEND_LINK}/${req.user.phone ? "" : "addphone"}`);
  }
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
