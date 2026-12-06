import createError from "http-errors";
import { PublicKey } from "../config/solana/main.js";
import { kv } from "../config/redis.js";
import { MEDIA_RULES, mediaKindOf, REVIEW_DOC_SCHEMA, reviewDocument } from "../lib/validation.js";
import { userChainId } from "./chainId.js";
import * as chain from "./chainService.js";
import * as moderation from "./moderationService.js";
import * as ipfs from "./ipfsService.js";
import * as orgService from "./orgService.js";
import * as reportService from "./reportService.js";
import * as userService from "./userService.js";

// Review lists can be cached for a while: only this backend can write reviews (the program is
// admin-only) and every post bumps the affected lists' version, so new reviews appear at once.
// Pages are keyed by that version, so one bump makes every cached page of the list stale (an
// older page's "current" flags change when its author posts an update).
const CACHE_SECONDS = 10 * 60;
const FIRST_PAGE = 10; // the page size the site asks for (pageQuery's default)
const versionKey = (kind, id) => `cache:ver:${kind}:${id}`;

async function listVersion(kind, id) {
  try {
    return (await kv.get(versionKey(kind, id))) ?? "0";
  } catch {
    return null; // cache unavailable: don't cache
  }
}

const bumpVersions = (orgId, userId) =>
  Promise.all([
    kv.incr(versionKey("org", orgId)),
    kv.incr(versionKey("user", userId)),
    kv.incr(versionKey("author", chain.userPda(userChainId(userId)).toBase58())),
  ]).catch(() => {});

// Usernames and hides are added after the cache, so changes to them show up at once.
async function withAuthorNames(page) {
  const [names, reviews] = await Promise.all([
    userService.usernamesByAuthor(page.reviews.map((r) => r.author)),
    reportService.withHides(page.reviews),
  ]);
  return { ...page, reviews: reviews.map((r) => ({ ...r, authorName: names.get(r.author) ?? null })) };
}

// The cache is an optimisation: if Redis is down, read and write straight through.
// `mustInclude` (a review address): only cache the page if it contains that review. Used when
// warming lists right after a post, in case the RPC node hasn't caught up with it yet.
async function cachedPage(kind, id, pageKey, compute, { mustInclude } = {}) {
  const version = await listVersion(kind, id);
  const key = version === null ? null : `cache:reviews:${kind}:${id}:v${version}:${pageKey}`;
  if (key) {
    try {
      const hit = await kv.get(key);
      if (hit) return JSON.parse(hit);
    } catch {
      // cache unavailable
    }
  }
  const value = await compute();
  // Don't cache a page with missing content, so a brief gateway problem doesn't stick.
  const complete = !value.reviews.some((r) => r.contentUnavailable);
  const caughtUp = !mustInclude || value.reviews.some((r) => r.reviewID === mustInclude);
  if (key && complete && caughtUp) {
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

/**
 * Turns an on-chain review account (+ its verified IPFS document) into what the frontend renders.
 * Documents whose stored copies were deleted (`removed`) aren't fetched; they're shown hidden.
 */
async function present({ address, data, author, current }, removed = new Set()) {
  const gone = removed.has(address);
  const parsed = gone ? null : reviewDocument.safeParse(await ipfs.fetchVerifiedJson(data.contentCid));
  const doc = parsed?.success ? parsed.data : null;
  return {
    reviewID: address, // the review's on-chain account address
    contentCid: data.contentCid, // lets anyone re-check the content against the chain
    author, // the reviewer's pseudonymous on-chain account (groups a person's reviews)
    current, // false: replaced by the same person's newer review; not counted in the rating
    rating: data.rating,
    time: new Date(Number(data.createdAt.toString()) * 1000).toISOString(),
    text: doc?.text ?? "",
    contentUnavailable: doc === null && !gone,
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

// Whether a person may review a place only changes when they post a review of it (or when the
// cooldown runs out, which is worked out from the stored date). Reading it from the chain takes
// 1.5-2.5 s, so it's cached per person and place, and written straight away when they post.
// Display only: posting always re-reads the chain, and the program enforces the rule.
const ELIGIBILITY_SECONDS = 24 * 60 * 60;
const eligibilityKey = (userId, orgId) => `cache:elig:${userId}:${orgId}`;

function rememberEligibility(userId, orgId, { current, nextAllowedAt }) {
  const value = {
    current: current && { address: current.address.toString(), rating: current.rating, createdAt: current.createdAt },
    nextAllowedAt,
  };
  return kv.set(eligibilityKey(userId, orgId), JSON.stringify(value), ELIGIBILITY_SECONDS).catch(() => {});
}

async function cachedEligibility(org, userId) {
  const hit = await kv.get(eligibilityKey(userId, org.orgID)).catch(() => null);
  if (hit) {
    const { current, nextAllowedAt } = JSON.parse(hit);
    return {
      current: current && { ...current, createdAt: new Date(current.createdAt) },
      nextAllowedAt: nextAllowedAt && new Date(nextAllowedAt),
    };
  }
  const fresh = await chain.reviewEligibility(org.chainID, userChainId(userId));
  rememberEligibility(userId, org.orgID, fresh);
  return fresh;
}

/** Whether the user can review an org now, and their current review of it if any. */
export async function getEligibility(orgId, userId) {
  const org = await orgService.findById(orgId);
  if (!org) throw createError(404, "Organization not found");
  const { current, nextAllowedAt: until } = await cachedEligibility(org, userId);
  const nextAllowedAt = until && until > new Date() ? until : null;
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
  const captions = ["images", "videos", "audios"].flatMap((kind) => input[kind].map((m) => m.caption));
  const [mediaCids, eligibility] = await Promise.all([
    timed("media", checkMedia(input)),
    timed("eligibility", chain.reviewEligibility(org.chainID, userChain)),
    timed("moderation", moderation.checkText([input.text, ...captions])),
  ]);
  assertCanReview(eligibility);
  // Photos and video frames only once they're confirmed to be ours (no paid checks on junk).
  await timed("mediaCheck", moderation.checkMedia(input));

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
  // Rebuild what the person sees next (the place's first page and star breakdown, their own list)
  // so it's already cached; only pages that contain the new review are kept.
  const reviewId = address.toBase58();
  bumpVersions(org.orgID, userId).then(() =>
    Promise.all([
      getOrgReviewPage(org.orgID, { limit: FIRST_PAGE }, { mustInclude: reviewId }),
      getRatingBreakdown(org.orgID, { mustInclude: reviewId }),
      getUserReviewPage(userId, { limit: FIRST_PAGE }, { mustInclude: reviewId }),
    ]).catch((err) => console.error("Warming lists after a post failed:", err.message))
  );
  rememberEligibility(userId, org.orgID, {
    current: { address, rating: input.rating, createdAt: new Date() },
    nextAllowedAt: new Date(Date.now() + chain.REVIEW_COOLDOWN_SECS * 1000),
  });
  // Asks Filebase to pin the media CIDs (a few small API calls; no file bytes through this
  // server). Does nothing while MEDIA_BACKUP is off. Never throws; failures are queued.
  ipfs.backUpMedia(mediaCids).catch(() => {});
  return address.toBase58();
}

const ORDER = {
  newest: (a, b) => b.data.createdAt.cmp(a.data.createdAt),
  oldest: (a, b) => a.data.createdAt.cmp(b.data.createdAt),
  highest: (a, b) => b.data.rating - a.data.rating || b.data.createdAt.cmp(a.data.createdAt),
  lowest: (a, b) => a.data.rating - b.data.rating || b.data.createdAt.cmp(a.data.createdAt),
};

/**
 * One page of an org's reviews: { reviews, nextBefore, nextOffset }.
 * - Default (newest first, no filter): every review, including each person's earlier ones, paged
 *   with `before` (the cursor from the previous page's nextBefore).
 * - With `rating` (1-5) or another `sort`: each person's current review only (the ones the rating
 *   and the breakdown count), paged with `offset` (from nextOffset). This reads every review
 *   account of the place (not their documents), so it's cached like any list.
 */
export async function getOrgReviewPage(orgId, { before, limit, rating, sort = "newest", offset = 0 }, { mustInclude } = {}) {
  const org = await orgService.findById(orgId);
  if (!org) throw createError(404, "Organization not found");
  if (!rating && sort === "newest") {
    const page = await cachedPage("org", orgId, `${before ?? "first"}:${limit}`, async () => {
      const page = await chain.fetchOrgReviewPage(org.chainID, { before, limit });
      return { reviews: await presentAll(page.reviews), nextBefore: page.nextBefore, nextOffset: null };
    }, { mustInclude });
    return withAuthorNames(page);
  }
  const page = await cachedPage("org", orgId, `r${rating ?? "all"}:${sort}:o${offset}:${limit}`, async () => {
    const all = (await chain.fetchOrgReviews(org.chainID))
      .filter((r) => r.current && (!rating || r.data.rating === rating))
      .sort(ORDER[sort]);
    const slice = all.slice(offset, offset + limit);
    return {
      reviews: await presentAll(slice),
      nextBefore: null,
      nextOffset: offset + limit < all.length ? offset + limit : null,
      total: all.length,
    };
  });
  return withAuthorNames(page);
}

/**
 * How a place's rating is made up: { counts: {1..5}, total }, from each person's current review
 * (hidden reviews included: their ratings still count). Cached until the next review of the place.
 */
export async function getRatingBreakdown(orgId, { mustInclude } = {}) {
  const org = await orgService.findById(orgId);
  if (!org) throw createError(404, "Organization not found");
  const version = await listVersion("org", orgId);
  const key = version === null ? null : `cache:breakdown:org:${orgId}:v${version}`;
  if (key) {
    const hit = await kv.get(key).catch(() => null);
    if (hit) return JSON.parse(hit);
  }
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const reviews = await chain.fetchOrgReviews(org.chainID);
  for (const r of reviews) if (r.current) counts[r.data.rating]++;
  const value = { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
  const caughtUp = !mustInclude || reviews.some((r) => String(r.address) === mustInclude);
  if (key && caughtUp) kv.set(key, JSON.stringify(value), CACHE_SECONDS).catch(() => {});
  return value;
}

// Presents a page of on-chain reviews (skipping documents whose copies were deleted).
async function presentAll(reviews) {
  const removed = await reportService.removedReviews(reviews.map((r) => r.address));
  return Promise.all(reviews.map((r) => present(r, removed)));
}

// Each review with the org it's about (a user's or an author's list).
async function withOrgs(page) {
  const orgs = await orgService.findByChainAddresses([...new Set(page.reviews.map((r) => r.data.organization.toBase58()))]);
  const presented = await presentAll(page.reviews);
  const reviews = page.reviews.map((r, i) => ({ ...(orgs.get(r.data.organization.toBase58()) ?? {}), ...presented[i] }));
  return { reviews, nextBefore: page.nextBefore };
}

/**
 * A public profile: { address, username, reviewCount, reviews, nextBefore }. `address` is the
 * author account shown on reviews; the profile reveals nothing the chain doesn't already link to it.
 */
export async function getAuthorPage(address, { before, limit }) {
  let author;
  try {
    author = new PublicKey(address);
  } catch {
    throw createError(404, "We couldn't find that profile.");
  }
  const page = await cachedPage("author", address, `${before ?? "first"}:${limit}`, async () => {
    const page = await chain.fetchAuthorReviewPage(author, { before, limit });
    return { ...(await withOrgs(page)), reviewCount: page.count };
  });
  const named = await withAuthorNames(page);
  const username = (await userService.usernamesByAuthor([address])).get(address) ?? null;
  if (!page.reviewCount && !username) throw createError(404, "We couldn't find that profile.");
  return { address, username, ...named };
}

/** The signed-in user's public identity: their author address and username. */
export async function getMyProfile(user) {
  return { address: chain.userPda(userChainId(user.id)).toBase58(), username: user.username ?? null };
}

/** Sets or removes the signed-in user's username (checked like review text). */
export async function setMyUsername(user, username) {
  if (username) await moderation.checkText([username]);
  const address = chain.userPda(userChainId(user.id)).toBase58();
  if (!(await userService.setUsername(user.id, username, username ? address : null))) {
    throw createError(409, "That username is taken. Try another.");
  }
  return { address, username };
}

/** One page of a user's reviews, newest first, each with the org it's about. */
export async function getUserReviewPage(userId, { before, limit }, { mustInclude } = {}) {
  const page = await cachedPage("user", userId, `${before ?? "first"}:${limit}`, async () => {
    return withOrgs(await chain.fetchUserReviewPage(userChainId(userId), { before, limit }));
  }, { mustInclude });
  return withAuthorNames(page);
}
