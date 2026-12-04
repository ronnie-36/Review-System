import express from "express";
import { validate } from "../middleware/errors.js";
import { orgSearchLimiter } from "../middleware/rateLimits.js";
import { z } from "zod";
import { entityId, nearbyQuery, orgSearchBody } from "../lib/validation.js";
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

// @route GET /org/nearby?lat=..&lng=..&radiusKm=2 -> reviewed places near a point, nearest first,
// each with ratingAverage, ratingCount and distanceKm (feeds the map's rating chips)
router.get("/nearby", validate(nearbyQuery, "query"), async (req, res) => {
  const { lat, lng, radiusKm } = req.validated.query;
  res.json(await orgService.findNearby(lat, lng, radiusKm));
});

// @route GET /org/:id -> one place (shareable /place/:id pages)
router.get("/:id", validate(z.object({ id: entityId }), "params"), async (req, res) => {
  const org = await orgService.findById(req.validated.params.id);
  if (!org) return res.status(404).json({ status: "error", message: "We couldn't find that place." });
  const { chainID, ...publicOrg } = org; // chainID is internal
  res.json(publicOrg);
});

export default router;
