import axios from "axios";
import createError from "http-errors";
import { nanoid } from "nanoid";
import config from "../config/env.js";
import { query } from "../config/db.js";
import { orgChainId } from "./chainId.js";
import { orgPda } from "./chainService.js";

// Columns returned to the browser.
const PUBLIC_COLUMNS = "orgID, placeID, name, loc_lat, loc_long, phone, address, email, website";

const first = (rows) => rows[0] ?? null;

export const findByPlaceId = async (placeId) =>
  first(await query(`SELECT ${PUBLIC_COLUMNS} FROM Organization WHERE placeID = ?`, [placeId]));

export const findById = async (orgId) =>
  first(await query(`SELECT ${PUBLIC_COLUMNS}, chainID FROM Organization WHERE orgID = ?`, [orgId]));

/** Batch lookup used when listing a user's reviews: on-chain org address -> public org row. */
export async function findByChainAddresses(addresses) {
  if (addresses.length === 0) return new Map();
  const rows = await query(
    `SELECT ${PUBLIC_COLUMNS}, chainAddress FROM Organization WHERE chainAddress IN (?)`,
    [addresses]
  );
  return new Map(rows.map(({ chainAddress, ...org }) => [chainAddress, org]));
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
  return org;
}
