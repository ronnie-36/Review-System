import createError from "http-errors";
import { kv } from "../config/redis.js";
import { MEDIA_RULES, mediaKindOf, REVIEW_DOC_SCHEMA, reviewDocument } from "../lib/validation.js";
import { userChainId } from "./chainId.js";
import * as chain from "./chainService.js";
import * as ipfs from "./ipfsService.js";
import * as orgService from "./orgService.js";

// Review lists can be cached for a while: only this backend can write reviews (the program is
// admin-only) and every post clears the affected lists, so new reviews still appear at once.
const CACHE_SECONDS = 10 * 60;
const orgCacheKey = (orgId) => `cache:reviews:org:${orgId}`;
const userCacheKey = (userId) => `cache:reviews:user:${userId}`;

// The cache is an optimisation: if Redis is down, read and write straight through.
async function cached(key, compute) {
  try {
    const hit = await kv.get(key);
    if (hit) return JSON.parse(hit);
  } catch {
    // cache unavailable
  }
  const value = await compute();
  // Don't cache a list with missing content, so a brief gateway problem doesn't stick.
  if (!value.some((r) => r.contentUnavailable)) {
    kv.set(key, JSON.stringify(value), CACHE_SECONDS).catch(() => {});
  }
  return value;
}

// Each media item gets its gateway URLs in fallback order; the frontend tries the next on error.
const toMedia = (items) =>
  items.map((m) => {
    const urls = ipfs.gatewayUrls(m.cid);
    return { cid: m.cid, url: urls[0], urls, caption: m.caption };
  });

/** Turns an on-chain review account (+ its verified IPFS document) into what the frontend renders. */
async function present({ address, data, author, current }) {
  const parsed = reviewDocument.safeParse(await ipfs.fetchVerifiedJson(data.contentCid));
  const doc = parsed.success ? parsed.data : null;
  return {
    reviewID: address, // the review's on-chain account address
    contentCid: data.contentCid, // lets anyone re-check the content against the chain
    author, // the reviewer's pseudonymous on-chain account (groups a person's reviews)
    current, // false: replaced by the same person's newer review; not counted in the rating
    rating: data.rating,
    time: new Date(Number(data.createdAt.toString()) * 1000).toISOString(),
    text: doc?.text ?? "",
    contentUnavailable: doc === null,
    images: toMedia(doc?.images ?? []),
    videos: toMedia(doc?.videos ?? []),
    audios: toMedia(doc?.audios ?? []),
  };
}

/**
 * Media must have been uploaded through our signed links (so it's in our Pinata account), be the
 * right kind for the list it's in, and be within the size cap. This stops reviews from pointing
 * at arbitrary content elsewhere on IPFS.
 */
async function checkMedia(input) {
  const items = ["images", "videos", "audios"].flatMap((kind) => input[kind].map((m) => ({ kind, cid: m.cid })));
  if (new Set(items.map((m) => m.cid)).size !== items.length) {
    throw createError(400, "The same file is attached more than once.");
  }
  const files = await Promise.all(items.map((m) => ipfs.findPinataFile(m.cid)));
  items.forEach((m, i) => {
    const file = files[i];
    if (!file) throw createError(400, "One of the attachments wasn't uploaded through Starstone. Please upload it again.");
    if (mediaKindOf(file.mimeType) !== m.kind || file.size > MEDIA_RULES[m.kind].maxBytes) {
      throw createError(400, "One of the attachments has the wrong type or is too large.");
    }
  });
  return items.map((m) => m.cid);
}

const formatDate = (date) =>
  date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** One current review per person per place: refuse with a clear date while on cooldown. */
function assertCanReview({ current, nextAllowedAt }) {
  if (nextAllowedAt) {
    const when = current ? `You reviewed this place on ${formatDate(current.createdAt)}. ` : "";
    throw createError(409, `${when}You can post an updated review from ${formatDate(nextAllowedAt)}.`);
  }
}

/** Whether the user can review an org now, and their current review of it if any. */
export async function getEligibility(orgId, userId) {
  const org = await orgService.findById(orgId);
  if (!org) throw createError(404, "Organization not found");
  const { current, nextAllowedAt } = await chain.reviewEligibility(org.chainID, userChainId(userId));
  return {
    canReview: !nextAllowedAt,
    nextAllowedAt: nextAllowedAt?.toISOString() ?? null,
    current: current && { reviewID: current.address, rating: current.rating, time: current.createdAt.toISOString() },
  };
}

/**
 * `input` is validated by lib/validation.js#newReview. Returns the review's on-chain address.
 * `timing` (optional) receives each phase's duration in ms, for the Server-Timing header.
 *
 * Phases: check attachments, then store the document (Pinata + Filebase) in parallel with
 * preparing the on-chain accounts, then write the review on-chain.
 */
export async function addReview(input, userId, timing = {}) {
  const timed = async (name, promise) => {
    const start = performance.now();
    try {
      return await promise;
    } finally {
      timing[name] = Math.round(performance.now() - start);
    }
  };

  const org = await orgService.findById(input.org);
  if (!org) throw createError(404, "Organization not found");
  const userChain = userChainId(userId);
  const [mediaCids, eligibility] = await Promise.all([
    timed("media", checkMedia(input)),
    timed("eligibility", chain.reviewEligibility(org.chainID, userChain)),
  ]);
  assertCanReview(eligibility);

  const document = {
    schema: REVIEW_DOC_SCHEMA,
    text: input.text,
    images: input.images,
    videos: input.videos,
    audios: input.audios,
  };
  const [contentCid] = await Promise.all([
    timed("ipfs", ipfs.pinJson(document, `review-${org.orgID}`)),
    timed("accounts", chain.prepareAccounts(org.chainID, userChain)),
  ]);
  let address;
  try {
    address = await timed("chain", chain.createReview(org.chainID, userChain, input.rating, contentCid));
  } catch (err) {
    // A parallel post by the same person can win the race; the program then refuses this one.
    assertCanReview(await chain.reviewEligibility(org.chainID, userChain).catch(() => ({})));
    throw err;
  }

  // Rating totals: swap out the person's previous current rating, if any. The chain is the source
  // of truth; if this fails, scripts/recompute-ratings.js rebuilds the totals.
  orgService
    .applyRating(org.orgID, input.rating, eligibility.current?.rating ?? null)
    .catch((err) => console.error("Rating totals update failed:", err.message));
  kv.del(orgCacheKey(org.orgID), userCacheKey(userId)).catch(() => {});
  // Asks Filebase to pin the media CIDs (a few small API calls; no file bytes through this
  // server). Does nothing while MEDIA_BACKUP is off. Never throws; failures are queued.
  ipfs.backUpMedia(mediaCids).catch(() => {});
  return address.toBase58();
}

export async function getOrgReviews(orgId) {
  const org = await orgService.findById(orgId);
  if (!org) throw createError(404, "Organization not found");
  return cached(orgCacheKey(orgId), async () =>
    Promise.all((await chain.fetchOrgReviews(org.chainID)).map(present))
  );
}

export async function getUserReviews(userId) {
  return cached(userCacheKey(userId), async () => {
    const reviews = await chain.fetchUserReviews(userChainId(userId));
    const orgs = await orgService.findByChainAddresses([
      ...new Set(reviews.map((r) => r.data.organization.toBase58())),
    ]);
    return Promise.all(
      reviews.map(async (r) => ({
        ...(orgs.get(r.data.organization.toBase58()) ?? {}),
        ...(await present(r)),
      }))
    );
  });
}
