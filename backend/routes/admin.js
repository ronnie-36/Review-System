// Moderation for admins (ADMIN_PHONES). Everyone else gets 404. Every decision is logged publicly.
import express from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { authorAddress, decisionBody } from "../lib/validation.js";
import * as reportService from "../services/reportService.js";

const router = express.Router();
router.use(requireAdmin()); // 404 for everyone else, signed in or not

const QUEUE_SIZE = 20;

// @route GET /admin/reports -> { open, reviews: [review details] }: reviews with open reports,
// most-reported first (the first 20)
router.get("/reports", async (req, res) => {
  const open = await reportService.openReports();
  const reviews = await Promise.all(
    open.slice(0, QUEUE_SIZE).map((r) => reportService.reviewForModeration(r.reviewAddress).catch(() => null))
  );
  res.json({ open: open.length, reviews: reviews.filter(Boolean) });
});

// @route GET /admin/review/:address -> one review's details, reports and decisions
router.get("/review/:address", validate(z.object({ address: authorAddress }), "params"), async (req, res) => {
  res.json(await reportService.reviewForModeration(req.validated.params.address));
});

// @route POST /admin/decide {review, action, reason?, note} -> { reportsClosed, removal, review }
router.post("/decide", validate(decisionBody), async (req, res) => {
  const result = await reportService.decide({ ...req.body, adminId: req.user.id });
  res.json({ ...result, review: await reportService.reviewForModeration(req.body.review) });
});

export default router;
