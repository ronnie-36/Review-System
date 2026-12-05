// IPFS storage.
//
//  - Review documents: the server computes the CID itself (CIDv1, raw, sha256), then stores the
//    bytes with Pinata AND Filebase (as a one-block CAR, so Filebase pins the very same CID).
//    One success is enough to continue; failures go on a retry queue.
//  - Media: the browser uploads straight to Pinata with a short-lived signed link. The backup copy
//    is made by asking Filebase to pin the same CID (Filebase fetches it from the IPFS network, so
//    media bytes never pass through this server). That API needs a paid Filebase plan, so it's
//    off unless MEDIA_BACKUP=filebase-pin.
//  - Repairs: a Redis queue of missing copies, worked through by one runner at a time.
//  - Reads: documents are fetched from a list of gateways and checked against their CID, so a
//    wrong or tampered response from any gateway is rejected.
import aws4 from "aws4";
import axios from "axios";
import createError from "http-errors";
import { CarWriter } from "@ipld/car/writer";
import { CID } from "multiformats/cid";
import * as raw from "multiformats/codecs/raw";
import { sha256 } from "multiformats/hashes/sha2";
import config from "../config/env.js";
import { kv } from "../config/redis.js";
import { cid as cidSchema } from "../lib/validation.js";

const PINATA_API = "https://api.pinata.cloud/v3";
const PINATA_UPLOADS = "https://uploads.pinata.cloud/v3";
const MAX_DOCUMENT_BYTES = 64 * 1024;
const REPLICATION_QUEUE = "ipfs:replicate";
const REPLICATION_LOCK = "lock:ipfs-replicate";

const pinataAuth = () => ({ Authorization: `Bearer ${config.PINATA_JWT}` });

// --- CIDs -----------------------------------------------------------------------------------

/** CIDv1 (raw codec, sha256) of the given bytes: what Pinata assigns to a small single-block file. */
export async function rawCid(bytes) {
  return CID.create(1, raw.code, await sha256.digest(bytes));
}

/** True only if `bytes` hash to `cidString` (which must be a raw sha256 CID). */
export async function matchesCid(cidString, bytes) {
  let cid;
  try {
    cid = CID.parse(cidString);
  } catch {
    return false;
  }
  if (cid.code !== raw.code || cid.multihash.code !== sha256.code) return false;
  return (await rawCid(bytes)).equals(cid);
}

export const gatewayUrls = (cid) => config.ipfsGateways.map((g) => g + cid);

// --- Reads ----------------------------------------------------------------------------------

/**
 * Returns the bytes of a raw CID from the first gateway whose response hashes to that CID, or
 * null if none does. Gateways are tried in order; mismatches are logged and skipped.
 */
async function fetchVerifiedBytes(cidString, { gateways = gatewayUrls(cidString), timeout = 6_000 } = {}) {
  if (!cidSchema.safeParse(cidString).success) return null;
  for (const url of gateways) {
    try {
      const { data } = await axios.get(url, { timeout, maxContentLength: MAX_DOCUMENT_BYTES, responseType: "arraybuffer" });
      const bytes = new Uint8Array(data);
      if (await matchesCid(cidString, bytes)) return bytes;
      console.warn(`IPFS: content from ${new URL(url).host} doesn't match ${cidString}; trying next gateway`);
    } catch {
      // unreachable, slow or too big: try the next gateway
    }
  }
  return null;
}

// A CID is a fingerprint of its content, so the document behind it can never change: once
// verified, it can be cached for as long as we like. Only verified bytes are ever cached.
const DOC_CACHE_SECONDS = 30 * 24 * 60 * 60;
const docCacheKey = (cid) => `cache:doc:${cid}`;

const cacheDocument = (cid, text) => kv.set(docCacheKey(cid), text, DOC_CACHE_SECONDS).catch(() => {});

/** Fetches a review document and returns the parsed JSON, or null if it can't be verified. */
export async function fetchVerifiedJson(cidString) {
  try {
    const hit = await kv.get(docCacheKey(cidString));
    if (hit) return JSON.parse(hit);
  } catch {
    // cache unavailable: fall through to the gateways
  }
  const bytes = await fetchVerifiedBytes(cidString);
  if (!bytes) return null;
  try {
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text);
    cacheDocument(cidString, text);
    return parsed;
  } catch {
    return null;
  }
}

// --- Filebase (S3-compatible API) ------------------------------------------------------------

async function filebaseRequest(method, key, { body, headers = {} } = {}) {
  const path = `/${config.FILEBASE_BUCKET}/${encodeURIComponent(key)}`;
  const signed = aws4.sign(
    {
      host: "s3.filebase.com",
      path,
      method,
      service: "s3",
      region: "us-east-1",
      headers: { "x-amz-content-sha256": "UNSIGNED-PAYLOAD", ...headers },
      body,
    },
    { accessKeyId: config.FILEBASE_KEY, secretAccessKey: config.FILEBASE_SECRET }
  );
  delete signed.headers.Host; // fetch derives it from the URL
  const res = await fetch(`https://s3.filebase.com${path}`, {
    method,
    headers: signed.headers,
    body,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Filebase ${method} ${key}: HTTP ${res.status}`);
  return res;
}

async function carBytes(rootCid, blocks) {
  const { writer, out } = CarWriter.create([rootCid]);
  const chunks = [];
  const collect = (async () => {
    for await (const chunk of out) chunks.push(chunk);
  })();
  for (const block of blocks) await writer.put(block);
  await writer.close();
  await collect;
  return Buffer.concat(chunks);
}

/** Imports a CAR into Filebase and checks Filebase pinned exactly `rootCid`. */
async function filebaseImportCar(rootCid, blocks) {
  const key = `${rootCid}.car`;
  await filebaseRequest("PUT", key, {
    body: await carBytes(rootCid, blocks),
    headers: { "x-amz-meta-import": "car", "Content-Type": "application/vnd.ipld.car" },
  });
  const head = await filebaseRequest("HEAD", key);
  const pinned = head.headers.get("x-amz-meta-cid");
  if (pinned !== rootCid.toString()) throw new Error(`Filebase pinned ${pinned}, expected ${rootCid}`);
}

// --- Pinata ---------------------------------------------------------------------------------

async function pinataUpload(bytes, name, mimeType) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mimeType }), name);
  form.append("network", "public");
  form.append("name", name);
  const res = await fetch(`${PINATA_UPLOADS}/files`, {
    method: "POST",
    headers: pinataAuth(),
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Pinata upload: HTTP ${res.status}`);
  return (await res.json()).data.cid;
}

/** Looks up a file in OUR Pinata account by CID: { mimeType, size } or null if it isn't ours. */
export async function findPinataFile(cid) {
  const res = await fetch(`${PINATA_API}/files/public?cid=${encodeURIComponent(cid)}&limit=1`, {
    headers: pinataAuth(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw createError(502, "Couldn't check uploaded files. Try again in a moment.");
  const file = (await res.json()).data?.files?.[0];
  return file ? { mimeType: file.mime_type, size: file.size } : null;
}

/** A one-time link the browser can upload a single file to (POST multipart, field "file"). */
export async function createUploadUrl({ mimeTypes, maxBytes, expiresSeconds = 600 }) {
  const res = await fetch(`${PINATA_UPLOADS}/files/sign`, {
    method: "POST",
    headers: { ...pinataAuth(), "Content-Type": "application/json" },
    body: JSON.stringify({
      network: "public",
      date: Math.floor(Date.now() / 1000),
      expires: expiresSeconds,
      max_file_size: maxBytes,
      allow_mime_types: mimeTypes,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw createError(502, "Couldn't prepare the upload. Try again in a moment.");
  return (await res.json()).data;
}

// --- Writes ---------------------------------------------------------------------------------

/**
 * Stores a JSON document with Pinata and Filebase and returns its CID. Succeeds if at least one
 * provider stored it (the other is retried later); fails with 503 if neither did.
 */
export async function pinJson(document, name) {
  const bytes = new TextEncoder().encode(JSON.stringify(document));
  if (bytes.length > MAX_DOCUMENT_BYTES) throw createError(413, "Review is too large.");
  const cid = await rawCid(bytes);

  const [pinata, filebase] = await Promise.allSettled([
    pinataUpload(bytes, `${name}.json`, "application/json").then((got) => {
      if (got !== cid.toString()) throw new Error(`Pinata returned ${got}, expected ${cid}`);
    }),
    filebaseImportCar(cid, [{ cid, bytes }]),
  ]);
  // We hold the exact bytes, so the first read after posting needn't touch IPFS.
  if (pinata.status === "fulfilled" || filebase.status === "fulfilled") {
    cacheDocument(cid.toString(), new TextDecoder().decode(bytes));
  }
  if (pinata.status === "rejected" && filebase.status === "rejected") {
    console.error("IPFS: both providers failed:", pinata.reason?.message, "|", filebase.reason?.message);
    throw createError(503, "Couldn't save the review right now. Please try again in a minute.");
  }
  for (const [provider, result] of [["pinata", pinata], ["filebase", filebase]]) {
    if (result.status === "rejected") {
      console.error(`IPFS: ${provider} failed for ${cid}:`, result.reason?.message);
      await queueRepair("doc", provider, cid.toString()).catch(() => {});
    }
  }
  return cid.toString();
}

// --- Media backup (Filebase pin-by-CID) -------------------------------------------------------

const filebasePinningToken = () =>
  Buffer.from(`${config.FILEBASE_KEY}:${config.FILEBASE_SECRET}:${config.FILEBASE_BUCKET}`).toString("base64");

/**
 * Asks Filebase to pin a CID it fetches from the IPFS network itself (IPFS Pinning Service API).
 * Needs a paid Filebase plan. Idempotent: pinning an already-pinned CID is fine.
 */
export async function filebasePinByCid(cid, name) {
  const res = await fetch(`${config.FILEBASE_PINNING_API}/pins`, {
    method: "POST",
    headers: { Authorization: `Bearer ${filebasePinningToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ cid, name }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Filebase pin ${cid}: HTTP ${res.status}`);
}

export const mediaBackupEnabled = () => config.MEDIA_BACKUP === "filebase-pin";

/**
 * Backs up media CIDs to Filebase when MEDIA_BACKUP=filebase-pin; otherwise does nothing (media
 * then lives on Pinata only). Never throws: failures are queued for the repair runner.
 */
export async function backUpMedia(cids) {
  if (!mediaBackupEnabled()) return;
  for (const cid of cids) {
    try {
      await filebasePinByCid(cid, `media-${cid}`);
    } catch (err) {
      console.error("IPFS: media backup failed:", err.message);
      await queueRepair("media", "filebase", cid).catch(() => {});
    }
  }
}

// --- Removal (serious moderation cases) -------------------------------------------------------

const REMOVED_SET = "ipfs:removed"; // CIDs we deleted on purpose: never repaired or re-cached

async function deletePinataCopies(cid) {
  const res = await fetch(`${PINATA_API}/files/public?cid=${encodeURIComponent(cid)}&limit=100`, {
    headers: pinataAuth(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Pinata lookup: HTTP ${res.status}`);
  const files = (await res.json()).data?.files ?? [];
  for (const file of files) {
    const del = await fetch(`${PINATA_API}/files/public/${encodeURIComponent(file.id)}`, {
      method: "DELETE",
      headers: pinataAuth(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!del.ok && del.status !== 404) throw new Error(`Pinata delete: HTTP ${del.status}`);
  }
  return files.length;
}

async function deleteFilebaseDocument(cid) {
  try {
    await filebaseRequest("DELETE", `${cid}.car`);
  } catch (err) {
    if (!/HTTP 404/.test(err.message)) throw err;
  }
}

async function deleteFilebasePins(cid) {
  const auth = { Authorization: `Bearer ${filebasePinningToken()}` };
  const res = await fetch(`${config.FILEBASE_PINNING_API}/pins?cid=${encodeURIComponent(cid)}`, {
    headers: auth,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Filebase pin lookup: HTTP ${res.status}`);
  for (const pin of (await res.json()).results ?? []) {
    const del = await fetch(`${config.FILEBASE_PINNING_API}/pins/${encodeURIComponent(pin.requestid)}`, {
      method: "DELETE",
      headers: auth,
      signal: AbortSignal.timeout(10_000),
    });
    if (!del.ok && del.status !== 404) throw new Error(`Filebase unpin: HTTP ${del.status}`);
  }
}

/**
 * Deletes our stored copies of a review document and its media: Pinata files, the Filebase
 * document (and media pins, when media backup is on), our document cache and any queued repairs.
 * The CIDs are remembered so nothing re-stores them. Copies other people keep elsewhere on IPFS,
 * and gateway caches, are out of our hands.
 * Returns one { cid, step, ok, error? } per step; safe to run again to retry failures.
 */
export async function removeStoredCopies(docCid, mediaCids = []) {
  const steps = [];
  const run = async (cid, step, fn) => {
    try {
      await fn();
      steps.push({ cid, step, ok: true });
    } catch (err) {
      steps.push({ cid, step, ok: false, error: err.message });
    }
  };
  for (const cid of [docCid, ...mediaCids]) {
    await run(cid, "remember", () => kv.addToSet(REMOVED_SET, cid));
  }
  await run(docCid, "pinata", () => deletePinataCopies(docCid));
  await run(docCid, "filebase", () => deleteFilebaseDocument(docCid));
  await run(docCid, "cache", async () => {
    await kv.del(docCacheKey(docCid));
    await kv.removeFromSet(REPLICATION_QUEUE, `doc:pinata:${docCid}`);
    await kv.removeFromSet(REPLICATION_QUEUE, `doc:filebase:${docCid}`);
  });
  for (const cid of mediaCids) {
    await run(cid, "pinata", () => deletePinataCopies(cid));
    if (mediaBackupEnabled()) await run(cid, "filebase", () => deleteFilebasePins(cid));
    await run(cid, "queue", () => kv.removeFromSet(REPLICATION_QUEUE, `media:filebase:${cid}`));
  }
  return steps;
}

// --- Repairs --------------------------------------------------------------------------------

/** Records a missing copy: kind "doc" | "media", provider "pinata" | "filebase". */
export async function queueRepair(kind, provider, cid) {
  await kv.addToSet(REPLICATION_QUEUE, `${kind}:${provider}:${cid}`);
}

async function repair(kind, provider, cid) {
  if ((await kv.setMembers(REMOVED_SET)).includes(cid)) return true; // deleted on purpose: drop it
  if (kind === "media") {
    if (provider !== "filebase" || !mediaBackupEnabled()) return false; // leave it queued
    await filebasePinByCid(cid, `media-${cid}`);
    return true;
  }
  // Documents are tiny: fetch a verified copy from the other provider's gateway and re-store it.
  const bytes = await fetchVerifiedBytes(cid, { timeout: 15_000 });
  if (!bytes) throw new Error(`no verified copy of ${cid} found to repair from`);
  const parsed = CID.parse(cid);
  if (provider === "pinata") {
    const got = await pinataUpload(bytes, `review-${cid}.json`, "application/json");
    if (got !== cid) throw new Error(`Pinata returned ${got}, expected ${cid}`);
  } else {
    await filebaseImportCar(parsed, [{ cid: parsed, bytes }]);
  }
  return true;
}

let runningHere = false;

/**
 * Works through the repair queue once. Only one runner at a time: per process (flag) and across
 * instances (Redis lock), so repairs never pile up. Returns { done, failed, skipped }.
 */
export async function processReplicationQueue() {
  if (runningHere) return { done: 0, failed: 0, skipped: 0 };
  runningHere = true;
  const owner = `${process.pid}-${Date.now()}`;
  try {
    if (!(await kv.set(REPLICATION_LOCK, owner, 600, { onlyIfAbsent: true }))) {
      return { done: 0, failed: 0, skipped: 0 }; // another instance is on it
    }
    let done = 0;
    let failed = 0;
    let skipped = 0;
    for (const item of await kv.setMembers(REPLICATION_QUEUE)) {
      const [kind, provider, cid] = item.split(":");
      try {
        if (await repair(kind, provider, cid)) {
          await kv.removeFromSet(REPLICATION_QUEUE, item);
          done++;
        } else {
          skipped++;
        }
      } catch (err) {
        console.error(`IPFS: repair of ${item} failed:`, err.message);
        failed++;
      }
    }
    if ((await kv.get(REPLICATION_LOCK)) === owner) await kv.del(REPLICATION_LOCK);
    return { done, failed, skipped };
  } finally {
    runningHere = false;
  }
}
