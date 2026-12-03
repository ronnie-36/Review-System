// All Solana program access lives here.
import createError from "http-errors";
import { getProgram, PublicKey, SystemProgram } from "../config/solana/main.js";

// The deployed program derives review PDAs from `review_count as u8`, so indexes wrap after 256
// and the 257th review would collide with the first. Until the program is redeployed with a
// wider seed, refuse cleanly instead of sending a transaction that is guaranteed to fail.
export const MAX_REVIEWS_PER_ACCOUNT = 256;

const pda = (seeds) => PublicKey.findProgramAddressSync(seeds, getProgram().programId)[0];

export const orgPda = (orgChainId) => pda([Buffer.from("organization"), Buffer.from(orgChainId)]);
export const userPda = (userChainId) => pda([Buffer.from("user"), Buffer.from(userChainId)]);
export const reviewPda = (orgAccount, index) =>
  pda([Buffer.from("review"), orgAccount.toBuffer(), Buffer.from([index])]);
export const userReviewPda = (userAccount, index) =>
  pda([Buffer.from("user_review"), userAccount.toBuffer(), Buffer.from([index])]);

const signer = () => getProgram().provider.wallet.publicKey;

export async function fetchOrg(orgChainId) {
  return getProgram().account.organization.fetchNullable(orgPda(orgChainId));
}

export async function fetchUser(userChainId) {
  return getProgram().account.user.fetchNullable(userPda(userChainId));
}

/** Creates the org's on-chain account if it doesn't exist yet. Returns the account data. */
export async function ensureOrg(orgChainId) {
  const existing = await fetchOrg(orgChainId);
  if (existing) return existing;
  await getProgram().methods
    .createOrganization(orgChainId)
    .accounts({ orgAccount: orgPda(orgChainId), user: signer(), systemProgram: SystemProgram.programId })
    .rpc();
  return fetchOrg(orgChainId);
}

/** Creates the user's on-chain account if it doesn't exist yet. Returns the account data. */
export async function ensureUser(userChainId) {
  const existing = await fetchUser(userChainId);
  if (existing) return existing;
  await getProgram().methods
    .createUser(userChainId)
    .accounts({ userAccount: userPda(userChainId), user: signer(), systemProgram: SystemProgram.programId })
    .rpc();
  return fetchUser(userChainId);
}

const isAccountInUse = (err) => /already in use/i.test(String(err?.message ?? "") + (err?.logs ?? []).join(" "));

/**
 * Writes a review. `content` = { text, rating, time, images, videos, audios } with IPFS CIDs.
 * Retries when another review for the same org/user landed first and took the next index.
 */
export async function createReview(orgChainId, userChainId, content, attempts = 3) {
  const orgAccount = orgPda(orgChainId);
  const userAccount = userPda(userChainId);

  for (let attempt = 1; ; attempt++) {
    const [org, user] = await Promise.all([ensureOrg(orgChainId), ensureUser(userChainId)]);
    const orgIndex = org.reviewCount.toNumber();
    const userIndex = user.reviewCount.toNumber();
    if (orgIndex >= MAX_REVIEWS_PER_ACCOUNT || userIndex >= MAX_REVIEWS_PER_ACCOUNT) {
      throw createError(409, "This organization has reached its review limit for now.");
    }
    const review = reviewPda(orgAccount, orgIndex);
    try {
      await getProgram().methods
        .createReview(orgChainId, userChainId, content)
        .accounts({
          orgAccount,
          userAccount,
          reviewAccount: review,
          userReviewAccount: userReviewPda(userAccount, userIndex),
          user: signer(),
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      return review;
    } catch (err) {
      if (attempt < attempts && isAccountInUse(err)) continue;
      throw err;
    }
  }
}

const range = (n) => [...Array(Math.min(n, MAX_REVIEWS_PER_ACCOUNT)).keys()];

/** Returns [{ address, data }] for every review of an org (empty if the org has none on-chain). */
export async function fetchOrgReviews(orgChainId) {
  const org = await fetchOrg(orgChainId);
  if (!org) return [];
  const orgAccount = orgPda(orgChainId);
  const addresses = range(org.reviewCount.toNumber()).map((i) => reviewPda(orgAccount, i));
  return withAddresses(addresses, await getProgram().account.review.fetchMultiple(addresses));
}

/** Returns [{ address, data }] for every review written by a user. */
export async function fetchUserReviews(userChainId) {
  const user = await fetchUser(userChainId);
  if (!user) return [];
  const userAccount = userPda(userChainId);
  const pointers = await getProgram().account.userReview.fetchMultiple(
    range(user.reviewCount.toNumber()).map((i) => userReviewPda(userAccount, i))
  );
  const addresses = pointers.filter(Boolean).map((p) => p.review);
  return withAddresses(addresses, await getProgram().account.review.fetchMultiple(addresses));
}

const withAddresses = (addresses, accounts) =>
  addresses
    .map((address, i) => ({ address: address.toBase58(), data: accounts[i] }))
    .filter((r) => r.data);
