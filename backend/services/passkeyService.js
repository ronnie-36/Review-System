// Passkeys (WebAuthn): after verifying their phone once, people can sign in with their device's
// fingerprint, face or PIN, with no text message. We store only public keys. Challenges are single
// use and expire after 5 minutes (Redis). The site's address is the relying party: passkeys made
// for starstone.rahul.kr only work there.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import createError from "http-errors";
import config from "../config/env.js";
import { query } from "../config/db.js";
import { kv } from "../config/redis.js";

const CHALLENGE_SECONDS = 5 * 60;
const MAX_PASSKEYS = 10;
const origin = () => new URL(config.FRONTEND_LINK).origin;
const rpID = () => new URL(config.FRONTEND_LINK).hostname;
const FAILED = "That passkey didn't work. Try again, or sign in with your phone number.";

// Names for common passkey providers (by AAGUID), so the list says where each passkey lives.
const PROVIDERS = {
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "iCloud Keychain",
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": "iCloud Keychain",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
  "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome on Mac",
};
export const providerName = (aaguid) => PROVIDERS[aaguid] ?? "Passkey";

/** The challenge inside a browser response (base64url), or null. */
export function challengeOf(response) {
  try {
    const json = Buffer.from(response.response.clientDataJSON, "base64url").toString("utf8");
    const { challenge } = JSON.parse(json);
    return typeof challenge === "string" && challenge.length <= 200 ? challenge : null;
  } catch {
    return null;
  }
}

// --- Storage ------------------------------------------------------------------------------------

const toCredential = (row) => ({
  id: row.credentialId,
  publicKey: new Uint8Array(row.publicKey),
  counter: Number(row.counter),
  transports: row.transports ? row.transports.split(",") : undefined,
});

export async function listForUser(userId) {
  const rows = await query(
    "SELECT credentialId, name, backedUp, createdAt, lastUsedAt, transports FROM Passkey WHERE userId = ? ORDER BY createdAt",
    [userId]
  );
  return rows.map((r) => ({
    id: r.credentialId,
    name: r.name,
    synced: Boolean(r.backedUp),
    createdAt: r.createdAt,
    lastUsedAt: r.lastUsedAt,
    transports: r.transports ? r.transports.split(",") : [],
  }));
}

/** Removes one of the user's passkeys; false if it wasn't theirs. */
export async function remove(userId, credentialId) {
  const res = await query("DELETE FROM Passkey WHERE userId = ? AND credentialId = ?", [userId, credentialId]);
  return res.affectedRows > 0;
}

export const removeAllForUser = (userId) => query("DELETE FROM Passkey WHERE userId = ?", [userId]);

// --- Adding a passkey (signed in) ---------------------------------------------------------------

/** Options for navigator.credentials.create, for a signed-in user with a verified phone. */
export async function registrationOptions(user, sid) {
  const existing = await listForUser(user.id);
  if (existing.length >= MAX_PASSKEYS) {
    throw createError(409, `You already have ${MAX_PASSKEYS} passkeys. Remove one to add another.`);
  }
  const options = await generateRegistrationOptions({
    rpName: "Starstone",
    rpID: rpID(),
    // Shown in the person's password manager. Never the full number.
    userName: user.phone ? `Starstone (number ending ${user.phone.slice(-4)})` : "Starstone account",
    userDisplayName: "Starstone",
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await kv.set(`webauthn:reg:${sid}`, options.challenge, CHALLENGE_SECONDS);
  return options;
}

/** Checks a new passkey from the browser and saves it. Returns its list entry. */
export async function register(user, sid, response) {
  const expected = await kv.take(`webauthn:reg:${sid}`);
  if (!expected) throw createError(400, "That took too long. Please try adding the passkey again.");
  let result;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge: expected,
      expectedOrigin: origin(),
      expectedRPID: rpID(),
      requireUserVerification: true,
    });
  } catch (err) {
    console.error("Passkey registration failed:", err.message);
    throw createError(400, "We couldn't add that passkey. Please try again.");
  }
  if (!result.verified) throw createError(400, "We couldn't add that passkey. Please try again.");
  const { credential, credentialBackedUp, aaguid } = result.registrationInfo;
  try {
    await query(
      "INSERT INTO Passkey (credentialId, userId, publicKey, counter, transports, backedUp, name) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        credential.id,
        user.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        credential.transports?.join(",") || null,
        credentialBackedUp ? 1 : 0,
        providerName(aaguid),
      ]
    );
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") throw createError(409, "This passkey is already added.");
    throw err;
  }
  return { id: credential.id, name: providerName(aaguid), synced: credentialBackedUp };
}

// --- Signing in with a passkey ------------------------------------------------------------------

/** Options for navigator.credentials.get: any passkey for this site (the device lists them). */
export async function authenticationOptions() {
  const options = await generateAuthenticationOptions({ rpID: rpID(), userVerification: "required" });
  await kv.set(`webauthn:auth:${options.challenge}`, "1", CHALLENGE_SECONDS);
  return options;
}

/** Checks a passkey sign-in. Returns the user's id. Throws 401 for anything that doesn't check out. */
export async function authenticate(response) {
  const challenge = challengeOf(response);
  // Single use: the challenge is deleted as it's checked.
  if (!challenge || !(await kv.take(`webauthn:auth:${challenge}`))) throw createError(401, FAILED);
  const id = typeof response?.id === "string" ? response.id : "";
  const [row] = await query(
    "SELECT p.credentialId, p.userId, p.publicKey, p.counter, p.transports FROM Passkey p JOIN users u ON u.id = p.userId WHERE p.credentialId = ? AND u.phone IS NOT NULL",
    [id]
  );
  if (!row) throw createError(401, "This passkey isn't linked to a Starstone account any more. Sign in with your phone number.");
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin(),
      expectedRPID: rpID(),
      credential: toCredential(row),
      requireUserVerification: true,
    });
  } catch (err) {
    console.error("Passkey sign-in failed:", err.message);
    throw createError(401, FAILED);
  }
  if (!result.verified) throw createError(401, FAILED);
  await query("UPDATE Passkey SET counter = ?, lastUsedAt = CURRENT_TIMESTAMP WHERE credentialId = ?", [
    result.authenticationInfo.newCounter,
    row.credentialId,
  ]);
  return row.userId;
}
