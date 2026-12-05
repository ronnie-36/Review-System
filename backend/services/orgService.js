import axios from "axios";
import createError from "http-errors";
import { nanoid } from "nanoid";
import config from "../config/env.js";
import { query } from "../config/db.js";
import { orgChainId } from "./chainId.js";
import { orgPda } from "./chainService.js";

// Columns returned to the browser (ratingSum/ratingCount become ratingAverage/ratingCount).
const PUBLIC_COLUMNS = "orgID, placeID, name, loc_lat, loc_long, phone, address, email, website, ratingSum, ratingCount";

/** Turns rating totals into an average (one decimal), or null when nobody has reviewed yet. */
const withRating = (row) => {
  if (!row) return row;
  const { ratingSum, ratingCount, ...org } = row;
  const count = Number(ratingCount ?? 0);
  return { ...org, ratingCount: count, ratingAverage: count ? Math.round((Number(ratingSum) / count) * 10) / 10 : null };
};

const first = (rows) => withRating(rows[0] ?? null);

export const findByPlaceId = async (placeId) =>
  first(await query(`SELECT ${PUBLIC_COLUMNS} FROM Organization WHERE placeID = ?`, [placeId]));

export const findById = async (orgId) =>
  first(await query(`SELECT ${PUBLIC_COLUMNS}, chainID FROM Organization WHERE orgID = ?`, [orgId]));

/**
 * Updates an org's rating totals after a review is recorded. With `previousRating` (the person's
 * earlier current review, now replaced) the count stays the same and the old rating is swapped out.
 */
export async function applyRating(orgId, rating, previousRating = null) {
  if (previousRating == null) {
    await query("UPDATE Organization SET ratingSum = ratingSum + ?, ratingCount = ratingCount + 1 WHERE orgID = ?", [rating, orgId]);
  } else {
    await query("UPDATE Organization SET ratingSum = ratingSum + ? - ? WHERE orgID = ?", [rating, previousRating, orgId]);
  }
}

/** Overwrites an org's totals (used by scripts/recompute-ratings.js). */
export async function setRatingTotals(orgId, sum, count) {
  await query("UPDATE Organization SET ratingSum = ?, ratingCount = ? WHERE orgID = ?", [sum, count, orgId]);
}

export const listAllForRecompute = () => query("SELECT orgID, chainID FROM Organization");

const toRad = (deg) => (deg * Math.PI) / 180;
/** Great-circle distance in km. */
function distanceKm(lat1, lng1, lat2, lng2) {
  const a =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/**
 * Places we know (they've been looked up or reviewed) within radiusKm of a point, nearest first,
 * at most `limit`. A bounding-box query on the (loc_lat, loc_long) index, then exact distances.
 */
export async function findNearby(lat, lng, radiusKm, limit = 50) {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(Math.cos(toRad(lat)), 0.01));
  const rows = await query(
    `SELECT ${PUBLIC_COLUMNS} FROM Organization
     WHERE loc_lat BETWEEN ? AND ? AND loc_long BETWEEN ? AND ? LIMIT 500`,
    [lat - dLat, lat + dLat, lng - dLng, lng + dLng]
  );
  return rows
    .map((row) => ({ ...withRating(row), distanceKm: Math.round(distanceKm(lat, lng, row.loc_lat, row.loc_long) * 100) / 100 }))
    .filter((org) => org.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

/** Batch lookup used when listing a user's reviews: on-chain org address -> public org row. */
export async function findByChainAddresses(addresses) {
  if (addresses.length === 0) return new Map();
  const rows = await query(
    `SELECT ${PUBLIC_COLUMNS}, chainAddress FROM Organization WHERE chainAddress IN (?)`,
    [addresses]
  );
  return new Map(rows.map(({ chainAddress, ...org }) => [chainAddress, withRating(org)]));
}

// Places API (New): https://developers.google.com/maps/documentation/places/web-service/place-details
async function fetchPlaceDetails(placeId) {
  try {
    const { data } = await axios.get(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        timeout: 10_000,
        headers: {
          "X-Goog-Api-Key": config.GOOGLE_API_KEY,
          "X-Goog-FieldMask": "displayName,location,formattedAddress,internationalPhoneNumber,websiteUri",
        },
      }
    );
    return data;
  } catch (err) {
    const status = err.response?.status;
    if (status === 400 || status === 404) throw createError(404, "Org Not Found");
    throw createError(502, "Couldn't reach Google Places. Try again in a moment.", { cause: err });
  }
}

/** Returns the org for a Google place, creating it from Place Details if it's new. */
export async function getOrCreateByPlaceId(placeId) {
  const existing = await findByPlaceId(placeId);
  if (existing) return existing;

  const place = await fetchPlaceDetails(placeId);
  const orgID = nanoid();
  const org = {
    orgID,
    placeID: placeId,
    name: place.displayName?.text ?? null,
    loc_lat: place.location?.latitude ?? null,
    loc_long: place.location?.longitude ?? null,
    phone: place.internationalPhoneNumber ?? null,
    address: place.formattedAddress ?? null,
    email: null,
    website: place.websiteUri ?? null,
  };
  try {
    const chainID = orgChainId(orgID);
    await query(
      `INSERT INTO Organization (orgID, chainID, chainAddress, placeID, name, loc_lat, loc_long, phone, address, email, website)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orgID, chainID, orgPda(chainID).toBase58(), placeId, org.name, org.loc_lat, org.loc_long, org.phone, org.address, org.email, org.website]
    );
  } catch (err) {
    // Two people opened the same new place at once: the other insert won, use its row.
    if (err.code === "ER_DUP_ENTRY") return findByPlaceId(placeId);
    throw err;
  }
  // The on-chain account is created lazily with the first review (see chainService.ensureOrg).
  return { ...org, ratingCount: 0, ratingAverage: null };
}
