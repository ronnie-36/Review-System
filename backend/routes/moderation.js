import express from "express";
import { validate } from "../middleware/errors.js";
import { authorAddress, pageQuery } from "../lib/validation.js";
import * as reportService from "../services/reportService.js";

const router = express.Router();

// @route GET /moderation/log?limit=20&before=N[&review=ADDRESS] -> { entries, nextBefore, totals }
// Every hide, restore and "kept" decision, newest first (or only those about one review). Public.
router.get("/log", validate(pageQuery.extend({ review: authorAddress.optional() }), "query"), async (req, res) => {
  res.json(await reportService.publicLog(req.validated.query));
});

export default router;
