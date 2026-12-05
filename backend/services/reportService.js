// Reports and hiding. Reviews can't be changed or deleted (they're on-chain), so "hiding" only
// means the site shows a placeholder with the reason instead of the review's content. The rating
// still counts and the on-chain record stays. Only a narrow list of reasons (REPORT_REASONS)
// can hide a review, and every decision goes into the public moderation log.
//
// Decisions are made by an operator with scripts/moderate.js; there's no admin web UI.
import createError from "http-errors";
import { getPool, query } from "../config/db.js";
import { REPORT_REASONS } from "../lib/validation.js";
import { userChainId } from "./chainId.js";
import * as chain from "./chainService.js";

/** Records a report from a signed-in user. Reporting the same review again changes nothing. */
export async function reportReview(user, { review, reason, note }) {
  const found = await chain.fetchReview(review);
  if (!found) throw createError(404, "We couldn't find that review.");
  if (found.author === chain.userPda(userChainId(user.id)).toBase58()) {
    throw createError(400, "You can't report your own review.");
  }
  await query("INSERT IGNORE INTO ReviewReport (reviewAddress, reporterId, reason, note) VALUES (?, ?, ?, ?)", [
    review,
    user.id,
    reason,
    note || null,
  ]);
}

/** Hidden reviews among `addresses`: Map(address -> { reason, at }). */
export async function hiddenByReview(addresses) {
  const unique = [...new Set(addresses)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await query("SELECT reviewAddress, reason, hiddenAt FROM ReviewHide WHERE reviewAddress IN (?)", [unique]);
  return new Map(rows.map((r) => [r.reviewAddress, { reason: r.reason, at: new Date(r.hiddenAt).toISOString() }]));
}

/**
 * What the site shows for a hidden review: everything except its content. The rating, date,
 * author and on-chain proof stay, so it's clear something was hidden, when, and why.
 */
export function hideContent(review, hidden) {
  if (!hidden) return review;
  return {
    ...review,
    text: "",
    images: [],
    videos: [],
    audios: [],
    hidden: { reason: hidden.reason, label: REPORT_REASONS[hidden.reason] ?? "Broke the rules", at: hidden.at },
  };
}

/** Applies hides to a list of reviews. */
export async function withHides(reviews) {
  const hidden = await hiddenByReview(reviews.map((r) => r.reviewID));
  if (hidden.size === 0) return reviews;
  return reviews.map((r) => hideContent(r, hidden.get(r.reviewID)));
}

// --- Decisions (scripts/moderate.js) -------------------------------------------------------------

/**
 * Logs a decision about a review and closes its open reports, in one transaction.
 * - hide: show a placeholder with `reason` instead of the content
 * - restore: show the content again
 * - keep: the review doesn't break the rules; close the reports without hiding
 * `note` is public: explain the decision without repeating what was hidden.
 */
export async function decide({ action, review, reason = null, note, orgID = null }) {
  if (!["hide", "restore", "keep"].includes(action)) throw new Error(`Unknown action ${action}`);
  if (action === "hide" && !REPORT_REASONS[reason]) {
    throw new Error(`Reason must be one of: ${Object.keys(REPORT_REASONS).join(", ")}`);
  }
  if (!note?.trim()) throw new Error("A public note is required");
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const [current] = await conn.query("SELECT reason FROM ReviewHide WHERE reviewAddress = ? FOR UPDATE", [review]);
    if (action === "hide") {
      await conn.query(
        "INSERT INTO ReviewHide (reviewAddress, reason) VALUES (?, ?) ON DUPLICATE KEY UPDATE reason = VALUES(reason)",
        [review, reason]
      );
    } else if (action === "restore") {
      if (current.length === 0) throw new Error("That review isn't hidden");
      await conn.query("DELETE FROM ReviewHide WHERE reviewAddress = ?", [review]);
    } else if (current.length > 0) {
      throw new Error("That review is hidden; use restore to show it again");
    }
    const [resolved] = await conn.query(
      "UPDATE ReviewReport SET resolvedAt = CURRENT_TIMESTAMP WHERE reviewAddress = ? AND resolvedAt IS NULL",
      [review]
    );
    await conn.query(
      "INSERT INTO ModerationLog (action, reviewAddress, orgID, reason, note, reportCount) VALUES (?, ?, ?, ?, ?, ?)",
      [action, review, orgID, action === "hide" ? reason : null, note.trim(), resolved.affectedRows]
    );
    await conn.commit();
    return { reportsClosed: resolved.affectedRows };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Reviews with open reports, most-reported first: [{ reviewAddress, reports: [{reason, note, createdAt}] }]. */
export async function openReports() {
  const rows = await query(
    "SELECT reviewAddress, reason, note, createdAt FROM ReviewReport WHERE resolvedAt IS NULL ORDER BY createdAt"
  );
  const byReview = new Map();
  for (const { reviewAddress, ...report } of rows) {
    if (!byReview.has(reviewAddress)) byReview.set(reviewAddress, []);
    byReview.get(reviewAddress).push(report);
  }
  return [...byReview].map(([reviewAddress, reports]) => ({ reviewAddress, reports })).sort((a, b) => b.reports.length - a.reports.length);
}

// --- The public log ------------------------------------------------------------------------------

/**
 * Newest first (optionally only about one `review`): { entries, nextBefore, totals }. Entries never say who reported or what was hidden;
 * they name the review (its on-chain address), the place, the decision and the public note.
 */
export async function publicLog({ before, limit, review }) {
  const where = [before && "l.id < ?", review && "l.reviewAddress = ?"].filter(Boolean);
  const rows = await query(
    `SELECT l.id, l.action, l.reviewAddress, l.reason, l.note, l.reportCount, l.createdAt, o.orgID, o.name
       FROM ModerationLog l LEFT JOIN Organization o ON o.orgID = l.orgID
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY l.id DESC LIMIT ?`,
    [...(before ? [before] : []), ...(review ? [review] : []), limit + 1]
  );
  const page = rows.slice(0, limit);
  const [totals] = await query(
    `SELECT (SELECT COUNT(*) FROM ReviewReport) AS reports,
            (SELECT COUNT(*) FROM ReviewHide) AS hidden,
            (SELECT COUNT(*) FROM ModerationLog WHERE action = 'keep') AS kept`
  );
  return {
    entries: page.map((r) => ({
      id: Number(r.id),
      action: r.action,
      reviewID: r.reviewAddress,
      reason: r.reason,
      label: r.reason ? REPORT_REASONS[r.reason] ?? null : null,
      note: r.note,
      reportCount: Number(r.reportCount),
      time: new Date(r.createdAt).toISOString(),
      org: r.orgID ? { orgID: r.orgID, name: r.name } : null,
    })),
    nextBefore: rows.length > limit ? Number(page[page.length - 1].id) : null,
    totals: { reports: Number(totals.reports), hidden: Number(totals.hidden), kept: Number(totals.kept) },
  };
}
