// Pseudonymous IDs for on-chain accounts.
//
// Internal user/org IDs never go on-chain directly. Instead we write a keyed hash:
// HMAC-SHA256(CHAIN_ID_SECRET, "<kind>:<id>"), truncated to 24 bytes and base64url-encoded
// = exactly 32 ASCII characters, the maximum length of a single PDA seed.
//
// This replaces the old Blowfish-ECB "encryption" (a legacy cipher removed from OpenSSL 3).
// The mapping is one-way, so lookups from chain -> DB use the stored `chainID` column.
import crypto from "crypto";
import config from "../config/env.js";

const KINDS = new Set(["user", "org"]);

export function chainId(kind, id) {
  if (!KINDS.has(kind)) throw new Error(`Unknown chain ID kind: ${kind}`);
  if (typeof id !== "string" || id.length === 0) throw new Error("chainId requires a non-empty id");
  return crypto
    .createHmac("sha256", config.CHAIN_ID_SECRET)
    .update(`${kind}:${id}`)
    .digest()
    .subarray(0, 24)
    .toString("base64url");
}

export const userChainId = (userId) => chainId("user", userId);
export const orgChainId = (orgId) => chainId("org", orgId);
