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
const listQuery = z.object({ offset: z.coerce.number().int().min(0).default(0) });
const details = (addresses) =>
  Promise.all(addresses.map((a) => reportService.reviewForModeration(a).catch(() => null))).then((r) => r.filter(Boolean));

// @route GET /admin/reports -> { open, reviews: [review details] }: reviews with open reports,
// most-reported first (the first 20)
router.get("/reports", async (req, res) => {
  const open = await reportService.openReports();
  res.json({ open: open.length, reviews: await details(open.slice(0, QUEUE_SIZE).map((r) => r.reviewAddress)) });
});

// @route GET /admin/hidden?offset=0 -> { total, reviews }: hidden reviews, most recently hidden first
router.get("/hidden", validate(listQuery, "query"), async (req, res) => {
  const { addresses, total } = await reportService.hiddenReviews({ offset: req.validated.query.offset, limit: QUEUE_SIZE });
  res.json({ total, reviews: await details(addresses) });
});

// @route GET /admin/decided?offset=0 -> { total, reviews }: reviews with decisions, latest first
router.get("/decided", validate(listQuery, "query"), async (req, res) => {
  const { addresses, total } = await reportService.decidedReviews({ offset: req.validated.query.offset, limit: QUEUE_SIZE });
  res.json({ total, reviews: await details(addresses) });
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
