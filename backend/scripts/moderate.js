#!/usr/bin/env node
// Decides reports about reviews. Every decision is written to the public moderation log
// (GET /moderation/log, shown at /moderation on the site), with the public note you give.
// Hiding never touches the chain: the review stays recorded and its rating still counts.
//
//   node scripts/moderate.js reports                          open reports, most-reported first
//   node scripts/moderate.js show <review>                    the review's content and its reports
//   node scripts/moderate.js hide <review> <reason> "<note>"  reasons: personal sexual hate illegal spam
//   node scripts/moderate.js keep <review> "<note>"           it doesn't break the rules: close reports
//   node scripts/moderate.js restore <review> "<note>"        show a hidden review again
//
// Notes are public. Explain the decision without repeating what was hidden.
import { closePool, query } from "../config/db.js";
import { closeRedis } from "../config/redis.js";
import { REPORT_REASONS } from "../lib/validation.js";
import * as chain from "../services/chainService.js";
import * as ipfs from "../services/ipfsService.js";
import * as orgService from "../services/orgService.js";
import * as reportService from "../services/reportService.js";

const [command, review, ...rest] = process.argv.slice(2);
const usage = () => {
  console.log("Usage: node scripts/moderate.js reports | show <review> | hide <review> <reason> \"<note>\" | keep <review> \"<note>\" | restore <review> \"<note>\"");
  console.log(`Reasons: ${Object.entries(REPORT_REASONS).map(([k, v]) => `${k} (${v})`).join(", ")}`);
  process.exitCode = 1;
};

async function loadReview(address) {
  const found = await chain.fetchReview(address);
  if (!found) throw new Error(`No review at ${address}`);
  const org = (await orgService.findByChainAddresses([found.data.organization.toBase58()])).values().next().value ?? null;
  return { ...found, org };
}

async function show(address) {
  const r = await loadReview(address);
  const doc = await ipfs.fetchVerifiedJson(r.data.contentCid).catch(() => null);
  const [hidden] = await query("SELECT reason, hiddenAt FROM ReviewHide WHERE reviewAddress = ?", [address]);
  console.log(`Review ${address}`);
  console.log(`  Place:   ${r.org?.name ?? "(unknown)"} (${r.org?.orgID ?? "-"})`);
  console.log(`  Rating:  ${r.data.rating}/5${r.current ? "" : " (earlier review, not counted)"}`);
  console.log(`  Posted:  ${new Date(Number(r.data.createdAt.toString()) * 1000).toISOString()}`);
  console.log(`  Status:  ${hidden ? `HIDDEN (${hidden.reason}) since ${new Date(hidden.hiddenAt).toISOString()}` : "visible"}`);
  console.log(`  Text:    ${doc ? JSON.stringify(doc.text) : "(couldn't load the document)"}`);
  for (const kind of ["images", "videos", "audios"]) {
    for (const m of doc?.[kind] ?? []) console.log(`  ${kind.slice(0, -1)}: ${ipfs.gatewayUrls(m.cid)[0]}${m.caption ? `  caption: ${JSON.stringify(m.caption)}` : ""}`);
  }
  const reports = await query("SELECT reason, note, createdAt, resolvedAt FROM ReviewReport WHERE reviewAddress = ? ORDER BY createdAt", [address]);
  console.log(`  Reports: ${reports.length}`);
  for (const p of reports) {
    console.log(`    - ${p.reason}${p.note ? `: ${JSON.stringify(p.note)}` : ""} (${new Date(p.createdAt).toISOString()}${p.resolvedAt ? ", closed" : ""})`);
  }
}

async function decide(action, address, reason, note) {
  const r = await loadReview(address);
  const { reportsClosed } = await reportService.decide({ action, review: address, reason, note, orgID: r.org?.orgID ?? null });
  console.log(`${action}: ${address} (${r.org?.name ?? "unknown place"}). Closed ${reportsClosed} report(s). Logged publicly.`);
}

try {
  if (command === "reports") {
    const open = await reportService.openReports();
    if (open.length === 0) console.log("No open reports.");
    for (const { reviewAddress, reports } of open) {
      const reasons = Object.entries(Object.groupBy(reports, (p) => p.reason)).map(([k, v]) => `${k} x${v.length}`);
      console.log(`${reviewAddress}  ${reports.length} report(s): ${reasons.join(", ")}`);
    }
  } else if (command === "show" && review) await show(review);
  else if (command === "hide" && review && rest.length === 2) await decide("hide", review, rest[0], rest[1]);
  else if ((command === "keep" || command === "restore") && review && rest.length === 1) await decide(command, review, null, rest[0]);
  else usage();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await Promise.all([closePool(), closeRedis()]);
}
