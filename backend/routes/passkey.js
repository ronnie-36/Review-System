// Passkeys: add one while signed in (verified phone required), sign in with one, list, remove.
import express from "express";
import { requireUser, startSession } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { passkeyLimiter } from "../middleware/rateLimits.js";
import { passkeyLoginBody, passkeyRegisterBody, passkeyRemoveBody } from "../lib/validation.js";
import * as passkeys from "../services/passkeyService.js";

const router = express.Router();
// Limits only the steps that do the checking (not viewing your list); the general API limit
// covers everything.

// @route GET /auth/passkey -> the signed-in user's passkeys
router.get("/", requireUser(), async (req, res) => {
  res.json({ passkeys: await passkeys.listForUser(req.user.id) });
});

// @route POST /auth/passkey/register/options -> options for navigator.credentials.create
router.post("/register/options", passkeyLimiter, requireUser(), async (req, res) => {
  res.json(await passkeys.registrationOptions(req.user, req.authSession.sid));
});

// @route POST /auth/passkey/register/verify {response}
router.post("/register/verify", passkeyLimiter, requireUser(), validate(passkeyRegisterBody), async (req, res) => {
  const passkey = await passkeys.register(req.user, req.authSession.sid, req.body.response);
  res.json({ status: "success", passkey });
});

// @route POST /auth/passkey/remove {id}
router.post("/remove", requireUser(), validate(passkeyRemoveBody), async (req, res) => {
  const removed = await passkeys.remove(req.user.id, req.body.id);
  res.status(removed ? 200 : 404).json(removed ? { status: "success" } : { status: "error", message: "Passkey not found." });
});

// @route POST /auth/passkey/login/options -> options for navigator.credentials.get
router.post("/login/options", passkeyLimiter, async (req, res) => {
  res.json(await passkeys.authenticationOptions());
});

// @route POST /auth/passkey/login/verify {response, remember?} -> signs in
router.post("/login/verify", passkeyLimiter, validate(passkeyLoginBody), async (req, res) => {
  const userId = await passkeys.authenticate(req.body.response);
  await startSession(res, userId, { remember: Boolean(req.body.remember), previousSid: req.authSession?.sid });
  res.json({ status: "success", message: "Signed in" });
});

export default router;
