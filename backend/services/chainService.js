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
 * Writes a review (rating + IPFS CID of its content document). Creates the org/user accounts on
 * first use. Returns the review account's address.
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
        .accountsPartial({ config: configPda(), organization, user, review, userReview, admin: admin() })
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

/** Every review of an org, newest first: [{ address, data }]. Empty if it has none on-chain. */
export async function fetchOrgReviews(orgChainId) {
  const org = await fetchOrg(orgChainId);
  if (!org) return [];
  const organization = orgPda(orgChainId);
  const addresses = indexes(org.reviewCount.toString()).map((i) => reviewPda(organization, i));
  return withAddresses(addresses, await fetchMany("review", addresses)).reverse();
}

/** Every review written by a user, newest first: [{ address, data }]. */
export async function fetchUserReviews(userChainId) {
  const usr = await fetchUser(userChainId);
  if (!usr) return [];
  const user = userPda(userChainId);
  const pointers = await fetchMany(
    "userReview",
    indexes(usr.reviewCount.toString()).map((i) => userReviewPda(user, i))
  );
  const addresses = pointers.filter(Boolean).map((p) => p.review);
  return withAddresses(addresses, await fetchMany("review", addresses)).reverse();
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
