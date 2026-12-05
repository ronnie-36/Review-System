import express from "express";
import config from "../config/env.js";
import { z } from "zod";
import { requireUser } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { contentCheckLimiter, reportLimiter, reviewWriteLimiter, uploadLimiter } from "../middleware/rateLimits.js";
import { onceForKey } from "../lib/idempotency.js";
import { entityId, MEDIA_RULES, mediaKindOf, newReview, orgReviewQuery, pageQuery, reportBody, reviewTextCheck, uploadRequest } from "../lib/validation.js";
import * as ipfs from "../services/ipfsService.js";
import * as moderation from "../services/moderationService.js";
import * as reportService from "../services/reportService.js";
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

// @route POST /review/check {text, captions} -> {ok: true}, or 422 with what to change.
// The same checks run again on POST /review/add; this one just answers before media is uploaded.
router.post("/check", requireUser(), contentCheckLimiter, validate(reviewTextCheck), async (req, res) => {
  await moderation.checkText([req.body.text, ...req.body.captions]);
  res.json({ ok: true });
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

// @route POST /review/report {review, reason, note} -> {ok: true}. Signed-in users with a verified
// phone only. A person decides each report (scripts/moderate.js) and logs it publicly.
router.post("/report", requireUser(), reportLimiter, validate(reportBody), async (req, res) => {
  await reportService.reportReview(req.user, req.body);
  res.json({ ok: true });
});

// @route GET /review/eligibility/:id -> { canReview, nextAllowedAt, current } for the signed-in user
router.get("/eligibility/:id", requireUser(), validate(z.object({ id: entityId }), "params"), async (req, res) => {
  res.json(await reviewService.getEligibility(req.validated.params.id, req.user.id));
});

// @route GET /review/byuser?limit=10&before=N -> { reviews, nextBefore }: the signed-in user's
// reviews, newest first
router.get("/byuser", requireUser(), validate(pageQuery, "query"), async (req, res) => {
  const { limit, before } = req.validated.query;
  res.json(await reviewService.getUserReviewPage(req.user.id, { limit, before }));
});

// @route GET /review/byorg/:id?limit=10&before=N[&rating=1-5][&sort=newest|oldest|highest|lowest][&offset=N]
//   -> { reviews, nextBefore, nextOffset, total? }. Filtered or re-sorted lists show current
//   reviews only and page with offset.
router.get(
  "/byorg/:id",
  validate(z.object({ id: entityId }), "params"),
  validate(orgReviewQuery, "query"),
  async (req, res) => {
    res.json(await reviewService.getOrgReviewPage(req.validated.params.id, req.validated.query));
  }
);

// @route GET /review/breakdown/:id -> { counts: {1..5}, total }: current reviews by star rating
router.get("/breakdown/:id", validate(z.object({ id: entityId }), "params"), async (req, res) => {
  res.json(await reviewService.getRatingBreakdown(req.validated.params.id));
});

export default router;
