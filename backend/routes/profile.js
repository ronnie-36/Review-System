import express from "express";
import { requireUser } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { contentCheckLimiter } from "../middleware/rateLimits.js";
import { authorAddress, pageQuery, usernameBody } from "../lib/validation.js";
import { z } from "zod";
import * as reviewService from "../services/reviewService.js";

const router = express.Router();

// @route GET /profile/me -> { address, username } for the signed-in user
router.get("/me", requireUser(), async (req, res) => {
  res.json(await reviewService.getMyProfile(req.user));
});

// @route PUT /profile/username {username | null} -> { address, username }
router.put("/username", requireUser(), contentCheckLimiter, validate(usernameBody), async (req, res) => {
  res.json(await reviewService.setMyUsername(req.user, req.body.username));
});

// @route GET /profile/:address?limit=10&before=N -> { address, username, reviewCount, reviews, nextBefore }
router.get(
  "/:address",
  validate(z.object({ address: authorAddress }), "params"),
  validate(pageQuery, "query"),
  async (req, res) => {
    res.json(await reviewService.getAuthorPage(req.validated.params.address, req.validated.query));
  }
);

export default router;
