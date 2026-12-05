import jwt from "jsonwebtoken";
import createError from "http-errors";
import config from "../config/env.js";
import * as userService from "../services/userService.js";

const COOKIE_NAME = "jwt";
const maxAgeMs = config.JWT_EXPIRES_IN_DAYS * 24 * 60 * 60 * 1000;

const cookieOptions = () => ({
  httpOnly: true, // not readable from JavaScript, so an XSS bug can't steal the session
  secure: config.isProduction,
  sameSite: "lax", // not sent on cross-site POSTs (CSRF); the app and API are same-site
  domain: config.COOKIE_DOMAIN || undefined,
  path: "/",
});

export function setSessionCookie(res, userId) {
  const token = jwt.sign({ id: userId }, config.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: `${config.JWT_EXPIRES_IN_DAYS}d`,
  });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: maxAgeMs });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

/** Sets req.user from the session cookie when it's valid; anonymous requests pass through. */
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
  try {
    req.user = (await userService.findById(payload.id)) ?? undefined;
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
