import createError from "http-errors";
import config from "../config/env.js";
import { getTwilio } from "../config/twilio.js";

const verifyService = () => getTwilio().verify.v2.services(config.TWILIO_VERIFY_SERVICE);

// Twilio Verify error codes we translate into user-facing 4xx errors.
// https://www.twilio.com/docs/api/errors
function translateTwilioError(err) {
  switch (err?.code) {
    case 60200: // invalid parameter (usually the phone number)
    case 21211:
    case 21614:
      return createError(400, "That phone number can't receive codes. Check the number and try again.");
    case 60203: // max send attempts reached
    case 60202: // max check attempts reached
      return createError(429, "Too many attempts for this number. Wait 10 minutes and try again.");
    case 60410: // blocked by Fraud Guard
    case 60605: // blocked by geo permissions
      return createError(403, "We can't send codes to this number's country.");
    case 20404: // verification not found = expired, already used, or never sent
      return createError(401, "Wrong OTP");
    default:
      return err;
  }
}

function assertAllowedCountry(phone) {
  const prefixes = config.otpAllowedPrefixes;
  if (prefixes.length && !prefixes.some((p) => phone.startsWith(p))) {
    throw createError(403, "We can't send codes to this number's country.");
  }
}

export async function sendOTP(phone) {
  assertAllowedCountry(phone);
  try {
    const verification = await verifyService().verifications.create({
      to: phone,
      channel: config.TWILIO_CHANNEL,
    });
    return verification.status === "pending";
  } catch (err) {
    throw translateTwilioError(err);
  }
}

/** Resolves true if the code is correct, false otherwise. */
export async function verifyOTP(phone, code) {
  try {
    const check = await verifyService().verificationChecks.create({ to: phone, code });
    return check.status === "approved";
  } catch (err) {
    const translated = translateTwilioError(err);
    if (translated.status === 401) return false;
    throw translated;
  }
}
