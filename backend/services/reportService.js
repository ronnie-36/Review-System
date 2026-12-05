// Reports and hiding. Reviews can't be changed or deleted (they're on-chain), so "hiding" only
// means the site shows a placeholder with the reason instead of the review's content. The rating
// still counts and the on-chain record stays. Only a narrow list of reasons (REPORT_REASONS)
// can hide a review, and every decision goes into the public moderation log.
//
// Decisions are made on the admin page (/admin, ADMIN_PHONES only) or with scripts/moderate.js.
// For serious cases ("remove") our stored copies of the content are deleted too.
import createError from "http-errors";
import { getPool, query } from "../config/db.js";
import { REPORT_REASONS } from "../lib/validation.js";
import { userChainId } from "./chainId.js";
import * as chain from "./chainService.js";
import * as ipfs from "./ipfsService.js";
import * as orgService from "./orgService.js";

/** Records a report from a signed-in user. Reporting the same review again changes nothing. */
export async function reportReview(user, { review, reason, note }) {
  const found = await chain.fetchReview(review);
  if (!found) throw createError(404, "We couldn't find that review.");
  if (found.author === chain.userPda(userChainId(user.id)).toBase58()) {
    throw createError(400, "You can't report your own review.");
  }
  const org = (await orgService.findByChainAddresses([found.data.organization.toBase58()])).values().next().value;
  await query("INSERT IGNORE INTO ReviewReport (reviewAddress, reporterId, orgID, reason, note) VALUES (?, ?, ?, ?, ?)", [
    review,
    user.id,
    org?.orgID ?? null,
    reason,
    note || null,
  ]);
}

/** Hidden reviews among `addresses`: Map(address -> { reason, at, contentRemoved }). */
export async function hiddenByReview(addresses) {
  const unique = [...new Set(addresses)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await query(
    "SELECT reviewAddress, reason, hiddenAt, contentRemovedAt FROM ReviewHide WHERE reviewAddress IN (?)",
    [unique]
  );
  return new Map(
    rows.map((r) => [
      r.reviewAddress,
      { reason: r.reason, at: new Date(r.hiddenAt).toISOString(), contentRemoved: Boolean(r.contentRemovedAt) },
    ])
  );
}

/** Reviews among `addresses` whose stored copies were deleted (their documents aren't fetched). */
export async function removedReviews(addresses) {
  const hidden = await hiddenByReview(addresses);
  return new Set([...hidden].filter(([, h]) => h.contentRemoved).map(([address]) => address));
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
    contentUnavailable: false,
    hidden: {
      reason: hidden.reason,
      label: REPORT_REASONS[hidden.reason] ?? "Broke the rules",
      at: hidden.at,
      contentRemoved: Boolean(hidden.contentRemoved),
    },
  };
}

/** Applies hides to a list of reviews. */
export async function withHides(reviews) {
  const hidden = await hiddenByReview(reviews.map((r) => r.reviewID));
  if (hidden.size === 0) return reviews;
  return reviews.map((r) => hideContent(r, hidden.get(r.reviewID)));
}

// --- Decisions (admin page and scripts/moderate.js) ---------------------------------------------

export const ACTIONS = ["hide", "restore", "keep", "remove"];

/**
 * Everything a moderator needs about one review: the content, place, status, reports and earlier
 * decisions. Reporters aren't identified, even here.
 */
export async function reviewForModeration(address) {
  const found = await chain.fetchReview(address);
  if (!found) throw createError(404, "There's no review at that address.");
  const [orgs, [hide], reports, decisions] = await Promise.all([
    orgService.findByChainAddresses([found.data.organization.toBase58()]),
    query("SELECT reason, hiddenAt, contentRemovedAt FROM ReviewHide WHERE reviewAddress = ?", [address]),
    query("SELECT reason, note, createdAt, resolvedAt FROM ReviewReport WHERE reviewAddress = ? ORDER BY createdAt", [address]),
    query("SELECT action, reason, note, reportCount, createdAt FROM ModerationLog WHERE reviewAddress = ? ORDER BY id", [address]),
  ]);
  const org = orgs.values().next().value ?? null;
  // Once our copies are deleted, don't fetch the document again (that could re-cache it).
  const doc = hide?.contentRemovedAt ? null : await ipfs.fetchVerifiedJson(found.data.contentCid).catch(() => null);
  const media = (kind) =>
    (doc?.[kind] ?? []).map((m) => ({ cid: m.cid, caption: m.caption, urls: ipfs.gatewayUrls(m.cid), url: ipfs.gatewayUrls(m.cid)[0] }));
  return {
    reviewID: address,
    contentCid: found.data.contentCid,
    author: found.author,
    current: found.current,
    rating: found.data.rating,
    time: new Date(Number(found.data.createdAt.toString()) * 1000).toISOString(),
    org: org && { orgID: org.orgID, name: org.name },
    text: doc?.text ?? null,
    images: media("images"),
    videos: media("videos"),
    audios: media("audios"),
    hidden: hide
      ? { reason: hide.reason, at: new Date(hide.hiddenAt).toISOString(), contentRemoved: Boolean(hide.contentRemovedAt) }
      : null,
    reports: reports.map((r) => ({ reason: r.reason, note: r.note, time: new Date(r.createdAt).toISOString(), open: !r.resolvedAt })),
    decisions: decisions.map((d) => ({ ...d, reportCount: Number(d.reportCount), time: new Date(d.createdAt).toISOString(), createdAt: undefined })),
  };
}

// Deletes stored copies; replaceable so tests can exercise "remove" without deleting anything.
let removeCopies = ipfs.removeStoredCopies;
export const setCopyRemover = (fn) => {
  removeCopies = fn ?? ipfs.removeStoredCopies;
};

/** The media CIDs a review's document points at (for deleting our copies). */
async function mediaCidsOf(contentCid) {
  const doc = await ipfs.fetchVerifiedJson(contentCid).catch(() => null);
  return ["images", "videos", "audios"].flatMap((kind) => (doc?.[kind] ?? []).map((m) => m.cid));
}

/**
 * Logs a decision about a review and closes its open reports, in one transaction.
 * - hide: show a placeholder with `reason` instead of the content
 * - restore: show the content again (not after its stored copies were deleted)
 * - keep: the review doesn't break the rules; close the reports without hiding
 * - remove: serious cases (someone's personal details, illegal content). Hides the review if it
 *   isn't already, then deletes our stored copies of its document and media. Final: it can't be
 *   shown again. Returns the deletion steps; running it again retries any that failed.
 * `note` is public: explain the decision without repeating what was hidden. `adminId` is kept
 * privately for accountability.
 */
export async function decide({ action, review, reason = null, note, adminId = null }) {
  if (!ACTIONS.includes(action)) throw createError(400, "Unknown action.");
  if (!note?.trim()) throw createError(400, "Write a public note explaining the decision.");
  const found = await chain.fetchReview(review);
  if (!found) throw createError(404, "There's no review at that address.");
  const orgID = (await orgService.findByChainAddresses([found.data.organization.toBase58()])).values().next().value?.orgID ?? null;
  // Read the media list before anything is deleted.
  const mediaCids = action === "remove" ? await mediaCidsOf(found.data.contentCid) : [];

  const conn = await getPool().getConnection();
  let reportsClosed;
  try {
    await conn.beginTransaction();
    const [[current]] = await conn.query(
      "SELECT reason, contentRemovedAt FROM ReviewHide WHERE reviewAddress = ? FOR UPDATE",
      [review]
    );
    if ((action === "hide" || (action === "remove" && !current)) && !REPORT_REASONS[reason]) {
      throw createError(400, "Choose the rule it breaks.");
    }
    if (action === "hide") {
      if (current?.contentRemovedAt) throw createError(409, "Its stored copies were already deleted.");
      await conn.query(
        "INSERT INTO ReviewHide (reviewAddress, reason) VALUES (?, ?) ON DUPLICATE KEY UPDATE reason = VALUES(reason)",
        [review, reason]
      );
    } else if (action === "restore") {
      if (!current) throw createError(409, "That review isn't hidden.");
      if (current.contentRemovedAt) throw createError(409, "Its stored copies were deleted, so it can't be shown again.");
      await conn.query("DELETE FROM ReviewHide WHERE reviewAddress = ?", [review]);
    } else if (action === "keep") {
      if (current) throw createError(409, "That review is hidden. Show it again instead.");
    } else {
      reason = current?.reason ?? reason;
      await conn.query(
        `INSERT INTO ReviewHide (reviewAddress, reason, contentRemovedAt) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE contentRemovedAt = COALESCE(contentRemovedAt, CURRENT_TIMESTAMP)`,
        [review, reason]
      );
    }
    const [resolved] = await conn.query(
      "UPDATE ReviewReport SET resolvedAt = CURRENT_TIMESTAMP WHERE reviewAddress = ? AND resolvedAt IS NULL",
      [review]
    );
    reportsClosed = resolved.affectedRows;
    // A retried removal isn't logged twice.
    if (!(action === "remove" && current?.contentRemovedAt)) {
      await conn.query(
        "INSERT INTO ModerationLog (action, reviewAddress, orgID, reason, note, reportCount, adminId) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [action, review, orgID, ["hide", "remove"].includes(action) ? reason : null, note.trim(), reportsClosed, adminId]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  // After the commit, so the site stops showing the content before the copies go.
  const removal = action === "remove" ? await removeCopies(found.data.contentCid, mediaCids) : null;
  return { reportsClosed, removal };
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

// --- Admin lists ---------------------------------------------------------------------------------

/** How many reviews are in each admin tab. */
export async function adminCounts() {
  const [row] = await query(
    `SELECT (SELECT COUNT(DISTINCT reviewAddress) FROM ReviewReport WHERE resolvedAt IS NULL) AS reports,
            (SELECT COUNT(*) FROM ReviewHide) AS hidden,
            (SELECT COUNT(DISTINCT reviewAddress) FROM ModerationLog) AS decided`
  );
  return { reports: Number(row.reports), hidden: Number(row.hidden), decided: Number(row.decided) };
}

// Each tab's candidates come from the database: { reviewAddress, orgID, reason(s), times... }.
const CANDIDATES = {
  reports: async ({ reason }) => {
    const rows = await query(
      `SELECT reviewAddress, COUNT(*) AS reports, MIN(createdAt) AS firstAt, MAX(createdAt) AS lastAt,
              MAX(orgID) AS orgID, GROUP_CONCAT(DISTINCT reason) AS reasons
         FROM ReviewReport WHERE resolvedAt IS NULL GROUP BY reviewAddress
         ${reason ? "HAVING SUM(reason = ?) > 0" : ""}`,
      reason ? [reason] : []
    );
    return rows.map((r) => ({ ...r, reports: Number(r.reports), at: r.lastAt }));
  },
  hidden: async ({ reason }) =>
    (
      await query(
        `SELECT h.reviewAddress, h.reason, h.hiddenAt AS at, h.contentRemovedAt,
                (SELECT l.orgID FROM ModerationLog l WHERE l.reviewAddress = h.reviewAddress ORDER BY l.id DESC LIMIT 1) AS orgID
           FROM ReviewHide h ${reason ? "WHERE h.reason = ?" : ""}`,
        reason ? [reason] : []
      )
    ),
  decided: async ({ reason, action }) => {
    const where = [reason && "l.reason = ?", action && "l.action = ?"].filter(Boolean);
    return query(
      `SELECT l.reviewAddress, l.action, l.reason, l.orgID, l.createdAt AS at, l.id
         FROM ModerationLog l JOIN (SELECT reviewAddress, MAX(id) AS id FROM ModerationLog GROUP BY reviewAddress) m ON m.id = l.id
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`,
      [...(reason ? [reason] : []), ...(action ? [action] : [])]
    );
  },
};

const SORTS = {
  newest: (a, b) => new Date(b.at) - new Date(a.at),
  oldest: (a, b) => new Date(a.at) - new Date(b.at),
  mostReported: (a, b) => b.reports - a.reports || new Date(a.firstAt) - new Date(b.firstAt),
  waitingLongest: (a, b) => new Date(a.firstAt) - new Date(b.firstAt),
};

const SEARCH_LIMIT = 200; // search reads each candidate's content, so it looks at the first 200

/** What a search matches in a case: the text, captions, place, reports' and decisions' notes, address. */
const searchable = (c) =>
  [
    c.text,
    ...["images", "videos", "audios"].flatMap((k) => c[k].map((m) => m.caption)),
    c.org?.name,
    ...c.reports.map((r) => r.note),
    ...c.decisions.map((d) => d.note),
    c.reviewID,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

/**
 * One admin tab, filtered, searched, sorted and paged: { total, reviews, places }.
 * `places` lists the places in this tab (before the place filter), for the filter menu.
 */
export async function adminCases({ tab, q, reason, action, org, sort, offset = 0, limit = 20 }) {
  let candidates = await CANDIDATES[tab]({ reason, action });
  const orgIDs = [...new Set(candidates.map((c) => c.orgID).filter(Boolean))];
  const names = orgIDs.length ? await query("SELECT orgID, name FROM Organization WHERE orgID IN (?)", [orgIDs]) : [];
  const places = names.map((o) => ({ orgID: o.orgID, name: o.name })).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  if (org) candidates = candidates.filter((c) => c.orgID === org);
  candidates.sort(SORTS[sort] ?? SORTS[tab === "reports" ? "mostReported" : "newest"]);

  const details = (list) =>
    Promise.all(list.map((c) => reviewForModeration(c.reviewAddress).catch(() => null))).then((r) => r.filter(Boolean));
  const needle = q?.trim().toLowerCase();
  if (!needle) {
    return { total: candidates.length, reviews: await details(candidates.slice(offset, offset + limit)), places };
  }
  const matches = (await details(candidates.slice(0, SEARCH_LIMIT))).filter((c) => searchable(c).includes(needle));
  return { total: matches.length, reviews: matches.slice(offset, offset + limit), places };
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
