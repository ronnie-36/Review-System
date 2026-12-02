import axios from "axios";
import createError from "http-errors";
import config from "../config/env.js";
import { cid as cidSchema } from "../lib/validation.js";
import { userChainId } from "./chainId.js";
import * as chain from "./chainService.js";
import * as orgService from "./orgService.js";

const ipfsUrl = (cid) => config.IPFS_URL + cid;

/** Fetches a small text object (review text or caption) from the IPFS gateway. */
async function fetchText(cid) {
  // On-chain data was validated when written; re-check so we never build arbitrary URLs.
  if (!cidSchema.safeParse(cid).success) return null;
  try {
    const { data } = await axios.get(ipfsUrl(cid), {
      timeout: 8_000,
      maxContentLength: 64 * 1024,
      responseType: "text",
      transformResponse: (d) => d,
    });
    return data;
  } catch {
    return null;
  }
}

const resolveMedia = (items) =>
  Promise.all(
    items.map(async (m) => ({ url: ipfsUrl(m.mediaref), caption: (await fetchText(m.caption)) ?? "" }))
  );

/** Turns an on-chain review account into the JSON shape the frontend renders. */
async function present({ address, data }) {
  const [text, images, videos, audios] = await Promise.all([
    fetchText(data.text),
    resolveMedia(data.images),
    resolveMedia(data.videos),
    resolveMedia(data.audios),
  ]);
  return {
    reviewID: address, // the review's on-chain account address
    rating: data.rating,
    time: data.time,
    text: text ?? "",
    contentUnavailable: text === null,
    images,
    videos,
    audios,
  };
}

export async function addReview(input, userId) {
  const org = await orgService.findById(input.org);
  if (!org) throw createError(404, "Organization not found");

  const content = {
    text: input.text,
    rating: input.rating,
    time: new Date().toISOString(),
    images: input.images,
    videos: input.videos,
    audios: input.audios,
  };
  const address = await chain.createReview(org.chainID, userChainId(userId), content);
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
  const orgs = await orgService.findByChainIds([...new Set(reviews.map((r) => r.data.organization))]);
  return Promise.all(
    reviews.map(async (r) => ({ ...(orgs.get(r.data.organization) ?? {}), ...(await present(r)) }))
  );
}
