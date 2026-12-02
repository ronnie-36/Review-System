import express from "express";
import { requireUser } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { reviewWriteLimiter } from "../middleware/rateLimits.js";
import { entityId, newReview } from "../lib/validation.js";
import { z } from "zod";
import * as reviewService from "../services/reviewService.js";

const router = express.Router();

// @route POST /review/add
router.post("/add", requireUser(), reviewWriteLimiter, validate(newReview), async (req, res) => {
  const reviewID = await reviewService.addReview(req.body, req.user.id);
  res.status(201).set("X-Review-ID", reviewID).json("added"); // the frontend matches "added"
});

// @route GET /review/byuser -> the signed-in user's reviews
router.get("/byuser", requireUser(), async (req, res) => {
  res.json(await reviewService.getUserReviews(req.user.id));
});

// @route GET /review/byorg/:id
router.get("/byorg/:id", validate(z.object({ id: entityId }), "params"), async (req, res) => {
  res.json(await reviewService.getOrgReviews(req.validated.params.id));
});

export default router;
