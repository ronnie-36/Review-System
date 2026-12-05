#!/usr/bin/env node
// Command-line moderation (the admin page at /admin does the same). Every decision is written to
// the public moderation log with the public note you give. Hiding never touches the chain: the
// review stays recorded and its rating still counts.
//
//   node scripts/moderate.js reports                          open reports, most-reported first
//   node scripts/moderate.js show <review>                    the review's content and its reports
//   node scripts/moderate.js hide <review> <reason> "<note>"  reasons: personal sexual hate illegal spam
//   node scripts/moderate.js keep <review> "<note>"           it doesn't break the rules: close reports
//   node scripts/moderate.js restore <review> "<note>"        show a hidden review again
//   node scripts/moderate.js remove <review> <reason> "<note>"  serious cases: hide AND delete our
//                                                             stored copies. Final. Run again to retry.
//
// Notes are public. Explain the decision without repeating what was hidden.
import { closePool } from "../config/db.js";
import { closeRedis } from "../config/redis.js";
import { REPORT_REASONS } from "../lib/validation.js";
import * as reportService from "../services/reportService.js";

const [command, review, ...rest] = process.argv.slice(2);
const usage = () => {
  console.log("Usage: node scripts/moderate.js reports | show <review> | hide|remove <review> <reason> \"<note>\" | keep|restore <review> \"<note>\"");
  console.log(`Reasons: ${Object.entries(REPORT_REASONS).map(([k, v]) => `${k} (${v})`).join(", ")}`);
  process.exitCode = 1;
};

async function show(address) {
  const r = await reportService.reviewForModeration(address);
  console.log(`Review ${address}`);
  console.log(`  Place:   ${r.org?.name ?? "(unknown)"} (${r.org?.orgID ?? "-"})`);
  console.log(`  Rating:  ${r.rating}/5${r.current ? "" : " (earlier review, not counted)"}`);
  console.log(`  Posted:  ${r.time}`);
  console.log(`  Status:  ${r.hidden ? `HIDDEN (${r.hidden.reason}) since ${r.hidden.at}${r.hidden.contentRemoved ? ", stored copies deleted" : ""}` : "visible"}`);
  console.log(`  Text:    ${r.text === null ? "(not available)" : JSON.stringify(r.text)}`);
  for (const kind of ["images", "videos", "audios"]) {
    for (const m of r[kind]) console.log(`  ${kind.slice(0, -1)}: ${m.url}${m.caption ? `  caption: ${JSON.stringify(m.caption)}` : ""}`);
  }
  console.log(`  Reports: ${r.reports.length}`);
  for (const p of r.reports) console.log(`    - ${p.reason}${p.note ? `: ${JSON.stringify(p.note)}` : ""} (${p.time}${p.open ? "" : ", closed"})`);
  for (const d of r.decisions) console.log(`  Decision: ${d.action}${d.reason ? ` (${d.reason})` : ""} ${d.time}: ${d.note}`);
}

async function decide(action, address, reason, note) {
  const { reportsClosed, removal } = await reportService.decide({ action, review: address, reason, note });
  console.log(`${action}: ${address}. Closed ${reportsClosed} report(s). Logged publicly.`);
  for (const step of removal ?? []) console.log(`  ${step.ok ? "ok    " : "FAILED"} ${step.step} ${step.cid}${step.error ? `: ${step.error}` : ""}`);
  if (removal?.some((s) => !s.ok)) console.log("Some deletions failed. Run the same command again to retry.");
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
  else if ((command === "hide" || command === "remove") && review && rest.length === 2) await decide(command, review, rest[0], rest[1]);
  else if ((command === "keep" || command === "restore") && review && rest.length === 1) await decide(command, review, null, rest[0]);
  else usage();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await Promise.all([closePool(), closeRedis()]);
}
