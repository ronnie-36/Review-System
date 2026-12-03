import createError from "http-errors";
import { REVIEW_DOC_SCHEMA, reviewDocument } from "../lib/validation.js";
import { userChainId } from "./chainId.js";
import * as chain from "./chainService.js";
import * as ipfs from "./ipfsService.js";
import * as orgService from "./orgService.js";

const toMedia = (items) => items.map((m) => ({ url: ipfs.gatewayUrl(m.cid), caption: m.caption }));

/** Turns an on-chain review account (+ its IPFS document) into the JSON the frontend renders. */
async function present({ address, data }) {
  const parsed = reviewDocument.safeParse(await ipfs.fetchJson(data.contentCid));
  const doc = parsed.success ? parsed.data : null;
  return {
    reviewID: address, // the review's on-chain account address
    rating: data.rating,
    time: new Date(Number(data.createdAt.toString()) * 1000).toISOString(),
    text: doc?.text ?? "",
    contentUnavailable: doc === null,
    images: toMedia(doc?.images ?? []),
    videos: toMedia(doc?.videos ?? []),
    audios: toMedia(doc?.audios ?? []),
  };
}

/** `input` is validated by lib/validation.js#newReview. Returns the review's on-chain address. */
export async function addReview(input, userId) {
  const org = await orgService.findById(input.org);
  if (!org) throw createError(404, "Organization not found");

  const document = {
    schema: REVIEW_DOC_SCHEMA,
    text: input.text,
    images: input.images,
    videos: input.videos,
    audios: input.audios,
  };
  const contentCid = await ipfs.pinJson(document, `review-${org.orgID}`);
  const address = await chain.createReview(org.chainID, userChainId(userId), input.rating, contentCid);
  return address.toBase58();
}

export async function getOrgReviews(orgId) {
  const org = await orgService.findById(orgId);
  if (!org) throw createError(404, "Organization not found");
  const reviews = await chain.fetchOrgReviews(org.chainID);
  return Promise.all(reviews.map(present));
}

export async function getUserReviews(userId) {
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
}
