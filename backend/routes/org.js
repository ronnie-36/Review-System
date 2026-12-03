import express from "express";
import { validate } from "../middleware/errors.js";
import { orgSearchLimiter } from "../middleware/rateLimits.js";
import { orgSearchBody } from "../lib/validation.js";
import * as orgService from "../services/orgService.js";

const router = express.Router();

// @route POST /org/search {place_id}
// Returns the org for a Google place. Only signed-in users (with a verified phone) can add a
// place we haven't seen yet, because that calls the paid Places API.
router.post("/search", orgSearchLimiter, validate(orgSearchBody), async (req, res) => {
  const { place_id } = req.body;
  const canCreate = Boolean(req.user?.phone);
  const org = canCreate
    ? await orgService.getOrCreateByPlaceId(place_id)
    : await orgService.findByPlaceId(place_id);
  if (!org) return res.status(404).json("Org Not Found"); // the frontend matches this string
  res.json(org);
});

export default router;
