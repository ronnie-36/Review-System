import express from "express";
import config from "../config/env.js";
import { z } from "zod";
import { requireUser } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { reviewWriteLimiter, uploadLimiter } from "../middleware/rateLimits.js";
import { onceForKey } from "../lib/idempotency.js";
import { entityId, MEDIA_RULES, mediaKindOf, newReview, pageQuery, uploadRequest } from "../lib/validation.js";
import * as ipfs from "../services/ipfsService.js";
import * as reviewService from "../services/reviewService.js";

const router = express.Router();

// @route POST /review/uploads {files: [{mimeType, size}]}
// Returns one short-lived upload link per file. The browser POSTs each file (multipart, field
// "file") straight to its link and gets back the file's CID, then lists the CIDs in /review/add.
router.post("/uploads", requireUser(), uploadLimiter, validate(uploadRequest), async (req, res) => {
  const uploads = await Promise.all(
    req.body.files.map(async ({ mimeType }) => {
      const rules = MEDIA_RULES[mediaKindOf(mimeType)];
      return { url: await ipfs.createUploadUrl({ mimeTypes: rules.signTypes, maxBytes: rules.maxBytes }) };
    })
  );
  res.json({ status: "success", uploads });
});

// @route POST /review/add  (header: Idempotency-Key)
router.post("/add", requireUser(), reviewWriteLimiter, validate(newReview), async (req, res) => {
  await onceForKey(req, res, "review", async () => {
    const timing = {};
    const reviewID = await reviewService.addReview(req.body, req.user.id, timing);
    // Shows up in the browser's devtools (Network -> Timing) to spot slow phases.
    res.set("Server-Timing", Object.entries(timing).map(([k, ms]) => `${k};dur=${ms}`).join(", "));
    res.set("Timing-Allow-Origin", config.FRONTEND_LINK);
    return { status: "success", reviewID };
  });
});

// @route GET /review/eligibility/:id -> { canReview, nextAllowedAt, current } for the signed-in user
router.get("/eligibility/:id", requireUser(), validate(z.object({ id: entityId }), "params"), async (req, res) => {
  res.json(await reviewService.getEligibility(req.validated.params.id, req.user.id));
});

// Without ?limit the list endpoints return the whole list as a plain array, the shape the
// pre-redesign frontend expects. TODO: remove once the redesigned frontend has shipped.
const sendPage = (req, res, page) => res.json(req.validated.query.limit ? page : page.reviews);

// @route GET /review/byuser?limit=10&before=N -> the signed-in user's reviews, newest first
router.get("/byuser", requireUser(), validate(pageQuery, "query"), async (req, res) => {
  const { limit = Infinity, before } = req.validated.query;
  sendPage(req, res, await reviewService.getUserReviewPage(req.user.id, { limit, before }));
});

// @route GET /review/byorg/:id?limit=10&before=N -> { reviews, nextBefore }, newest first
router.get(
  "/byorg/:id",
  validate(z.object({ id: entityId }), "params"),
  validate(pageQuery, "query"),
  async (req, res) => {
    const { limit = Infinity, before } = req.validated.query;
    sendPage(req, res, await reviewService.getOrgReviewPage(req.validated.params.id, { limit, before }));
  }
);

export default router;
