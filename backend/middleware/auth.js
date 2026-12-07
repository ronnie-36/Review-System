import jwt from "jsonwebtoken";
import createError from "http-errors";
import config from "../config/env.js";
import * as sessionService from "../services/sessionService.js";

const COOKIE_NAME = "jwt";
const DAY_MS = 24 * 60 * 60 * 1000;

const cookieOptions = () => ({
  httpOnly: true, // not readable from JavaScript, so an XSS bug can't steal the session
  secure: config.isProduction,
  sameSite: "lax", // not sent on cross-site POSTs (CSRF); the app and API are same-site
  domain: config.COOKIE_DOMAIN || undefined,
  path: "/",
});

/**
 * Signs `userId` in: a new session row (sessionService) and a cookie naming it. "Remember me"
 * lasts REMEMBER_ME_DAYS, otherwise JWT_EXPIRES_IN_DAYS; never extended. Replaces `previousSid`
 * (the session being upgraded, e.g. when a Google account adds its phone).
 */
export async function startSession(res, userId, { remember = false, previousSid } = {}) {
  if (previousSid) await sessionService.remove(previousSid);
  const sid = await sessionService.create(userId, { remember });
  const days = sessionService.sessionDays(remember);
  const token = jwt.sign({ id: userId, sid, r: remember ? 1 : 0 }, config.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: `${days}d`,
  });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: days * DAY_MS });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

/**
 * Sets req.user (and req.authSession = {sid, remember}) from the session cookie when the session is
 * live; anonymous requests pass through. Cookies without a session id (issued before sessions were
 * stored) or for ended sessions are dropped.
 */
export async function loadUser(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return next();
  let payload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    clearSessionCookie(res); // expired or tampered: drop it
    return next();
  }
  if (typeof payload.sid !== "string" || typeof payload.id !== "string") {
    clearSessionCookie(res);
    return next();
  }
  try {
    const user = await sessionService.findUser(payload.sid, payload.id);
    if (!user) {
      clearSessionCookie(res); // signed out (here or everywhere) or expired
      return next();
    }
    req.user = user;
    req.authSession = { sid: payload.sid, remember: payload.r === 1 };
    next();
  } catch (err) {
    next(err);
  }
}

/** Whether a user can moderate (their verified phone is in ADMIN_PHONES). */
export const isAdmin = (user) => Boolean(user?.phone) && config.adminPhones.includes(user.phone);

/** Requires an admin. Everyone else gets a plain 404, so the admin API doesn't advertise itself. */
export const requireAdmin = () => (req, res, next) => {
  if (!isAdmin(req.user)) return next(createError(404, "Not found"));
  next();
};

/** Requires a signed-in user. Unless `allowWithoutPhone`, the account must have a verified phone. */
export const requireUser =
  ({ allowWithoutPhone = false } = {}) =>
  (req, res, next) => {
    if (!req.user) return next(createError(401, "Please log in to continue."));
    if (!allowWithoutPhone && !req.user.phone) {
      return next(createError(403, "Add and verify your phone number to continue."));
    }
    next();
  };
