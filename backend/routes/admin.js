// Moderation for admins (ADMIN_PHONES). Everyone else gets 404. Every decision is logged publicly.
import express from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/auth.js";
import { validate } from "../middleware/errors.js";
import { adminCasesQuery, authorAddress, decisionBody } from "../lib/validation.js";
import * as reportService from "../services/reportService.js";

const router = express.Router();
router.use(requireAdmin()); // 404 for everyone else, signed in or not

const QUEUE_SIZE = 20;

// @route GET /admin/counts -> { reports, hidden, decided }: how many reviews are in each tab
router.get("/counts", async (req, res) => {
  res.json(await reportService.adminCounts());
});

// @route GET /admin/cases?tab=reports|hidden|decided&q=&reason=&action=&org=&sort=&offset=
//   -> { total, reviews, places }. Search looks at text, captions, place, notes and the address.
router.get("/cases", validate(adminCasesQuery, "query"), async (req, res) => {
  res.json(await reportService.adminCases({ ...req.validated.query, limit: QUEUE_SIZE }));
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
