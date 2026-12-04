#!/usr/bin/env node
// Rebuilds every organization's rating totals from the chain: the sum and count of each person's
// CURRENT review (earlier, replaced reviews don't count). Safe to run any time.
//
//   node scripts/recompute-ratings.js
import { closePool } from "../config/db.js";
import * as chain from "../services/chainService.js";
import * as orgService from "../services/orgService.js";

let updated = 0;
for (const { orgID, chainID } of await orgService.listAllForRecompute()) {
  const current = (await chain.fetchOrgReviews(chainID)).filter((r) => r.current);
  const sum = current.reduce((total, r) => total + r.data.rating, 0);
  await orgService.setRatingTotals(orgID, sum, current.length);
  if (current.length) updated++;
}
console.log(`Recomputed rating totals (${updated} organizations have reviews).`);
await closePool();
