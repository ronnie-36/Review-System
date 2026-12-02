// IPFS access: reading through the public gateway, writing (pinning) through a pinning service.
import axios from "axios";
import createError from "http-errors";
import config from "../config/env.js";
import { cid as cidSchema } from "../lib/validation.js";

export const gatewayUrl = (cid) => config.IPFS_URL + cid;

/** Fetches and parses a small JSON document. Returns null if it's missing, slow or not JSON. */
export async function fetchJson(cid) {
  // CIDs come from chain data we wrote; re-check so we never build arbitrary URLs.
  if (!cidSchema.safeParse(cid).success) return null;
  try {
    const { data } = await axios.get(gatewayUrl(cid), {
      timeout: 8_000,
      maxContentLength: 64 * 1024,
      responseType: "json",
    });
    return typeof data === "object" && data !== null ? data : null;
  } catch {
    return null;
  }
}

/**
 * Pins a JSON document and returns its CID.
 * Not wired up yet: the Pinata integration comes in the uploads PR.
 */
// eslint-disable-next-line no-unused-vars
export async function pinJson(document, name) {
  throw createError(503, "Posting reviews is temporarily unavailable while uploads are being set up.");
}
