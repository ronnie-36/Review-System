// All Solana program access lives here (program: programs/starstone).
import { getProgram, PROGRAM_ID, PublicKey } from "../config/solana/main.js";

const pda = (seeds) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];
const u64le = (n) => {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(n));
  return buf;
};

export const configPda = () => pda([Buffer.from("config")]);
export const orgPda = (orgChainId) => pda([Buffer.from("organization"), Buffer.from(orgChainId)]);
export const userPda = (userChainId) => pda([Buffer.from("user"), Buffer.from(userChainId)]);
export const reviewPda = (orgAccount, index) =>
  pda([Buffer.from("review"), orgAccount.toBuffer(), u64le(index)]);
export const userReviewPda = (userAccount, index) =>
  pda([Buffer.from("user_review"), userAccount.toBuffer(), u64le(index)]);
export const userOrgPda = (userAccount, orgAccount) =>
  pda([Buffer.from("user_org"), userAccount.toBuffer(), orgAccount.toBuffer()]);

// Mirrors REVIEW_COOLDOWN_SECS in programs/starstone/src/lib.rs (the program enforces it; we check
// first so people get a clear message instead of a failed transaction).
export const REVIEW_COOLDOWN_SECS = 30 * 24 * 60 * 60;

const admin = () => getProgram().provider.wallet.publicKey;

export const fetchOrg = (orgChainId) => getProgram().account.organization.fetchNullable(orgPda(orgChainId));
export const fetchUser = (userChainId) => getProgram().account.user.fetchNullable(userPda(userChainId));

// Accounts known to exist on-chain (they're never deleted), so repeat posts skip the lookup.
const knownAccounts = new Set();

/** Creates the org's on-chain account if it doesn't exist yet. */
export async function ensureOrg(orgChainId) {
  const key = `org:${orgChainId}`;
  if (knownAccounts.has(key)) return;
  if (await fetchOrg(orgChainId)) return void knownAccounts.add(key);
  await getProgram()
    .methods.createOrganization(orgChainId)
    .accountsPartial({ config: configPda(), organization: orgPda(orgChainId), admin: admin() })
    .rpc();
  knownAccounts.add(key);
}

/** Creates the user's on-chain account if it doesn't exist yet. */
export async function ensureUser(userChainId) {
  const key = `user:${userChainId}`;
  if (knownAccounts.has(key)) return;
  if (await fetchUser(userChainId)) return void knownAccounts.add(key);
  await getProgram()
    .methods.createUser(userChainId)
    .accountsPartial({ config: configPda(), user: userPda(userChainId), admin: admin() })
    .rpc();
  knownAccounts.add(key);
}

/** Makes sure the org's and user's accounts exist (run in parallel with other posting work). */
export const prepareAccounts = (orgChainId, userChainId) =>
  Promise.all([ensureOrg(orgChainId), ensureUser(userChainId)]);

const accountExists = async (address) =>
  (await getProgram().provider.connection.getAccountInfo(address, "confirmed")) !== null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The person's current review of an org and when they may post the next one.
 * Returns { current: { address, rating, createdAt } | null, nextAllowedAt: Date | null }.
 */
export async function reviewEligibility(orgChainId, userChainId) {
  const record = await getProgram().account.userOrg.fetchNullable(
    userOrgPda(userPda(userChainId), orgPda(orgChainId))
  );
  if (!record || record.reviewCount === 0) {
    // No record: either a first review, or a review from before the one-review rule (those have
    // no UserOrg). Find the latter so callers treat it as the current review (no cooldown applies).
    const legacy = (await fetchUserReviews(userChainId)).find((r) => r.data.organization.equals(orgPda(orgChainId)));
    return {
      current: legacy && {
        address: legacy.address,
        rating: legacy.data.rating,
        createdAt: new Date(Number(legacy.data.createdAt.toString()) * 1000),
      },
      nextAllowedAt: null,
    };
  }
  const latest = await getProgram().account.review.fetchNullable(record.latestReview);
  const lastAt = Number(record.lastReviewAt.toString());
  const next = new Date((lastAt + REVIEW_COOLDOWN_SECS) * 1000);
  return {
    current: latest && {
      address: record.latestReview.toBase58(),
      rating: latest.rating,
      createdAt: new Date(lastAt * 1000),
    },
    nextAllowedAt: next > new Date() ? next : null,
  };
}

/**
 * Writes a review (rating + IPFS CID of its content document). Creates the org/user accounts on
 * first use. Returns the review account's address. The program refuses a second review of the
 * same org by the same person within REVIEW_COOLDOWN_SECS (callers check reviewEligibility first).
 *
 * Review addresses are derived from the org's and user's current review counts, so two writes
 * racing for the same org/user target the same slot and one fails. When a write fails, we check
 * whether the slot we aimed for is now taken; if so we re-read the counters and retry. (We don't
 * inspect the error itself: @anchor-lang/core 1.2.2 builds SendTransactionError with an outdated
 * signature, so failed sends surface as "Unknown action 'undefined'" with no logs.)
 */
export async function createReview(orgChainId, userChainId, rating, contentCid, attempts = 4) {
  await prepareAccounts(orgChainId, userChainId); // instant if already prepared
  const organization = orgPda(orgChainId);
  const user = userPda(userChainId);

  for (let attempt = 1; ; attempt++) {
    const [org, usr] = await Promise.all([fetchOrg(orgChainId), fetchUser(userChainId)]);
    const review = reviewPda(organization, org.reviewCount.toString());
    const userReview = userReviewPda(user, usr.reviewCount.toString());
    try {
      await getProgram()
        .methods.createReview(orgChainId, userChainId, rating, contentCid)
        .accountsPartial({
          config: configPda(),
          organization,
          user,
          review,
          userReview,
          userOrg: userOrgPda(user, organization),
          admin: admin(),
        })
        .rpc();
      return review;
    } catch (err) {
      const lostRace = (await accountExists(review)) || (await accountExists(userReview));
      if (attempt < attempts && lostRace) {
        await sleep(100 + Math.random() * 300 * attempt); // spread out competing retries
        continue;
      }
      throw err;
    }
  }
}

const indexes = (count) => [...Array(Number(count)).keys()];

// Indexes for one page, newest first: (before-1) down to (before-limit), clamped to [0, count).
export function pageIndexes(count, before, limit) {
  const start = Math.min(before ?? count, count);
  const end = Math.max(0, start - limit);
  const indexes = [];
  for (let i = start - 1; i >= end; i--) indexes.push(i);
  return { indexes, nextBefore: end > 0 ? end : null };
}

/**
 * One page of an org's reviews, newest first: { reviews: [{ address, data, author, current }],
 * nextBefore } (pass nextBefore back as `before` for the next page; null = no more).
 * `author` is the reviewer's pseudonymous on-chain account; `current` is false for reviews the
 * same person has since replaced (they stay visible but don't count in the rating).
 */
export async function fetchOrgReviewPage(orgChainId, { before, limit = Infinity } = {}) {
  const org = await fetchOrg(orgChainId);
  if (!org) return { reviews: [], nextBefore: null };
  const organization = orgPda(orgChainId);
  const { indexes, nextBefore } = pageIndexes(Number(org.reviewCount.toString()), before, limit);
  const addresses = indexes.map((i) => reviewPda(organization, i));
  return { reviews: await markCurrent(withAddresses(addresses, await fetchMany("review", addresses))), nextBefore };
}

/** Every review of an org, newest first (used by scripts; the API pages). */
export const fetchOrgReviews = async (orgChainId) => (await fetchOrgReviewPage(orgChainId)).reviews;

/** One page of a user's reviews, newest first: { reviews, nextBefore } as above. */
export const fetchUserReviewPage = (userChainId, options) => fetchAuthorReviewPage(userPda(userChainId), options);

/**
 * One page of the reviews written by an author account (the user PDA shown publicly as `author`),
 * newest first. Lets public profile pages list reviews knowing only the public address.
 */
export async function fetchAuthorReviewPage(user, { before, limit = Infinity } = {}) {
  let usr;
  try {
    usr = await getProgram().account.user.fetchNullable(user);
  } catch (err) {
    // Some other kind of account (e.g. a place's, or a wallet): not an author.
    if (/discriminator|deserializ/i.test(err.message)) usr = null;
    else throw err;
  }
  if (!usr) return { reviews: [], nextBefore: null, count: 0 };
  const count = Number(usr.reviewCount.toString());
  const { indexes, nextBefore } = pageIndexes(count, before, limit);
  const pointers = await fetchMany("userReview", indexes.map((i) => userReviewPda(user, i)));
  const addresses = pointers.filter(Boolean).map((p) => p.review);
  return { reviews: await markCurrent(withAddresses(addresses, await fetchMany("review", addresses))), nextBefore, count };
}

/** One review by its address ({ address, data, author, current }), or null if there's none there. */
export async function fetchReview(address) {
  let key, data;
  try {
    key = new PublicKey(address);
  } catch {
    return null;
  }
  try {
    data = await getProgram().account.review.fetchNullable(key);
  } catch (err) {
    if (/discriminator|deserializ/i.test(err.message)) return null; // a different kind of account
    throw err;
  }
  return data ? (await markCurrent([{ address, data }]))[0] : null;
}

/** Every review written by a user, newest first. */
export const fetchUserReviews = async (userChainId) => (await fetchUserReviewPage(userChainId)).reviews;

// Looks up each (author, org) pair's UserOrg record once and flags the reviews it doesn't point
// at as earlier ones. Reviews from before the one-review rule have no record: they count as current.
async function markCurrent(reviews) {
  const pairs = [...new Set(reviews.map((r) => `${r.data.user.toBase58()}|${r.data.organization.toBase58()}`))];
  const records = await fetchMany(
    "userOrg",
    pairs.map((p) => {
      const [user, org] = p.split("|");
      return userOrgPda(new PublicKey(user), new PublicKey(org));
    })
  );
  const latestByPair = new Map(pairs.map((p, i) => [p, records[i]?.latestReview?.toBase58() ?? null]));
  return reviews.map((r) => {
    const latest = latestByPair.get(`${r.data.user.toBase58()}|${r.data.organization.toBase58()}`);
    return { ...r, author: r.data.user.toBase58(), current: latest === null || latest === r.address };
  });
}

// getMultipleAccounts accepts at most 100 addresses per call.
async function fetchMany(accountName, addresses) {
  const client = getProgram().account[accountName];
  const chunks = [];
  for (let i = 0; i < addresses.length; i += 100) chunks.push(addresses.slice(i, i + 100));
  return (await Promise.all(chunks.map((c) => client.fetchMultiple(c)))).flat();
}

const withAddresses = (addresses, accounts) =>
  addresses
    .map((address, i) => ({ address: address.toBase58(), data: accounts[i] }))
    .filter((r) => r.data);

/** The server wallet (pays for and signs every write): its address and balance in SOL. */
export async function walletBalance() {
  const { provider } = getProgram();
  const lamports = await provider.connection.getBalance(provider.wallet.publicKey);
  return { address: provider.wallet.publicKey.toBase58(), sol: lamports / 1e9 };
}
