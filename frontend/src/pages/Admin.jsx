import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import Avatar from "../components/Avatar.jsx";
import InfoPanel from "../components/InfoPanel.jsx";
import TopBar from "../components/TopBar.jsx";
import Spinner, { LoadingPage } from "../components/Spinner.jsx";
import { admin } from "../lib/api.js";
import { explorerUrl, formatDate, shortAddress } from "../lib/format.js";
import { displayName } from "../lib/identity.js";
import { REPORT_REASONS } from "../lib/reports.js";
import { useAuth } from "../lib/session.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";
import NotFound from "./NotFound.jsx";

const NOTE_MAX = 500;
const CONFIRM_WORD = "delete";

/** Reported photos start blurred; click to see one. */
function Media({ item, kind }) {
  const [shown, setShown] = useState(false);
  if (kind === "audios") return <a href={item.url} target="_blank" rel="noreferrer">Open audio{item.caption ? `: ${item.caption}` : ""}</a>;
  return (
    <figure className="admin-media">
      {shown ? (
        kind === "images" ? <img src={item.url} alt="" /> : <video src={item.url} controls preload="metadata" />
      ) : (
        <button type="button" onClick={() => setShown(true)}>Show {kind === "images" ? "photo" : "video"}</button>
      )}
      {item.caption && <figcaption>{item.caption}</figcaption>}
    </figure>
  );
}

function Status({ review }) {
  if (!review.hidden) return <span className="log-badge">Visible</span>;
  if (review.hidden.contentRemoved) return <span className="log-badge is-remove">Hidden · copies deleted</span>;
  return <span className="log-badge is-hide">Hidden · {review.hidden.reason}</span>;
}

/** The most common reason among open reports, to start the form with. */
function likelyReason(review) {
  const counts = {};
  for (const r of review.reports.filter((p) => p.open)) counts[r.reason] = (counts[r.reason] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

const ACTION_TEXT = {
  keep: { button: "Keep it", submit: "Keep and close reports", placeholder: "e.g. A negative review of the service; it doesn't break the rules." },
  hide: { button: "Hide", submit: "Hide this review", placeholder: "e.g. Not about this place: an advert for another business." },
  remove: { button: "Hide and delete copies", submit: "Delete stored copies", placeholder: "e.g. It included a staff member's phone number." },
  restore: { button: "Show again", submit: "Show it again", placeholder: "e.g. On a second look it doesn't break the rules." },
};

function DecisionForm({ review, onDecided }) {
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState(review.hidden?.reason ?? likelyReason(review));
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sending, setSending] = useState(false);

  const removed = review.hidden?.contentRemoved;
  const hasOpen = review.reports.some((r) => r.open);
  const actions = !review.hidden ? [...(hasOpen ? ["keep"] : []), "hide", "remove"] : removed ? ["remove"] : ["restore", "remove"];
  const needsReason = (action === "hide" || action === "remove") && !review.hidden;
  const ready = action && note.trim() && (!needsReason || reason) && (action !== "remove" || confirm.trim().toLowerCase() === CONFIRM_WORD);

  async function submit(e) {
    e.preventDefault();
    if (!ready) return;
    setSending(true);
    try {
      const result = await admin.decide({ review: review.reviewID, action, reason: needsReason ? reason : undefined, note: note.trim() });
      const failed = result.removal?.filter((s) => !s.ok) ?? [];
      if (failed.length) toast.warn(`Logged, but ${failed.length} deletion step(s) failed. Try "Delete copies again".`);
      else toast.success("Decision saved and logged publicly.");
      setAction(null);
      setNote("");
      setConfirm("");
      onDecided(result.review);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="decision" onSubmit={submit}>
      <div className="decision-actions" role="group" aria-label="Decision">
        {actions.map((a) => (
          <button key={a} type="button" className={`btn btn-outline${a === "remove" ? " is-danger" : ""}`} aria-pressed={action === a} onClick={() => setAction(a)}>
            {a === "remove" && removed ? "Delete copies again" : ACTION_TEXT[a].button}
          </button>
        ))}
      </div>
      {action && (
        <>
          {needsReason && (
            <label className="field">
              <span className="label">Which rule does it break?</span>
              <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="" disabled>Choose a rule</option>
                {Object.entries(REPORT_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
          {action === "remove" && (
            <div className="notice warn" role="note">
              <span>
                <strong>Serious cases only: someone's personal details, or illegal content.</strong> This hides the review and deletes Starstone's stored copies of its text and media. It can't be undone: the review can never be shown again. The on-chain record and rating stay, and copies others made elsewhere on IPFS are out of our reach. For illegal content, also report it to the authorities.
              </span>
            </div>
          )}
          <label className="field">
            <span className="label">Public note <span className="muted">(shown in the moderation log; don't repeat the content)</span></span>
            <textarea className="textarea" style={{ minHeight: 76 }} maxLength={NOTE_MAX} value={note} placeholder={ACTION_TEXT[action].placeholder} onChange={(e) => setNote(e.target.value)} />
          </label>
          {action === "remove" && (
            <label className="field">
              <span className="label">Type "{CONFIRM_WORD}" to confirm</span>
              <input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </label>
          )}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-outline" onClick={() => setAction(null)}>Cancel</button>
            <button type="submit" className={`btn ${action === "remove" ? "btn-danger" : "btn-primary"}`} disabled={!ready || sending}>
              {sending ? "Saving…" : ACTION_TEXT[action].submit}
            </button>
          </div>
        </>
      )}
    </form>
  );
}

/** One reported (or looked-up) review: content, reports, past decisions and the decision form. */
function Case({ review, onDecided }) {
  const open = review.reports.filter((r) => r.open);
  return (
    <article className="card admin-case">
      <div className="review-head">
        <Status review={review} />
        <span className="score">★ {review.rating}</span>
        <span className="muted">{formatDate(review.time)}{review.current ? "" : " · earlier review"}</span>
        <a className="proof-link" style={{ marginLeft: "auto" }} href={explorerUrl(review.reviewID)} target="_blank" rel="noreferrer">
          On-chain · {shortAddress(review.reviewID)}
        </a>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontWeight: 600 }}>
        {review.org ? <Link to={`/place/${review.org.orgID}`}>{review.org.name || "A place"}</Link> : "Unknown place"}
        <span className="muted" style={{ fontWeight: 400 }}>by</span>
        <Link to={`/u/${review.author}`} className="author"><Avatar address={review.author} size={22} /><span className="author-name">{displayName(review.author)}</span></Link>
      </div>
      {review.text === null ? (
        <p className="muted" style={{ margin: 0, fontStyle: "italic" }}>{review.hidden?.contentRemoved ? "Stored copies deleted." : "The text couldn't be loaded."}</p>
      ) : (
        <p className="review-text admin-text">{review.text || <span className="muted">(no text)</span>}</p>
      )}
      {review.images.length + review.videos.length + review.audios.length > 0 && (
        <div className="media-strip">
          {["images", "videos", "audios"].flatMap((kind) => review[kind].map((m) => <Media key={m.cid} item={m} kind={kind} />))}
        </div>
      )}
      <div className="admin-reports">
        <strong className="small">{open.length} open {open.length === 1 ? "report" : "reports"}{review.reports.length > open.length ? ` · ${review.reports.length - open.length} closed` : ""}</strong>
        <ul>
          {review.reports.map((r, i) => (
            <li key={i} className={r.open ? "" : "muted"}>
              <strong>{REPORT_REASONS[r.reason] ?? r.reason}</strong>
              {r.note && <> · “{r.note}”</>} <span className="muted">· {formatDate(r.time)}</span>
            </li>
          ))}
        </ul>
        {review.decisions.length > 0 && (
          <ul>
            {review.decisions.map((d, i) => (
              <li key={i} className="muted">Decision: {d.action}{d.reason ? ` (${d.reason})` : ""}, {formatDate(d.time)}: {d.note}</li>
            ))}
          </ul>
        )}
      </div>
      <DecisionForm key={`${review.hidden?.reason}-${review.hidden?.contentRemoved}`} review={review} onDecided={onDecided} />
    </article>
  );
}

const TABS = [
  ["reports", "Open reports"],
  ["hidden", "Hidden"],
  ["decided", "Recently decided"],
];
const SORTS = {
  reports: [["mostReported", "Most reported"], ["waitingLongest", "Waiting longest"], ["newest", "Newest report"]],
  hidden: [["newest", "Recently hidden"], ["oldest", "Hidden longest"]],
  decided: [["newest", "Latest decision"], ["oldest", "Oldest decision"]],
};
const ACTION_LABELS = [["hide", "Hidden"], ["keep", "Kept"], ["restore", "Shown again"], ["remove", "Copies deleted"]];
const EMPTY = { reports: "No open reports.", hidden: "No hidden reviews.", decided: "No decisions yet." };
const NO_FILTERS = { q: "", reason: "", action: "", org: "", sort: "" };

/** The text box updates the search a moment after typing stops. */
function useDebounced(value, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function Toolbar({ tab, filters, setFilters, places }) {
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const active = Object.entries(filters).some(([k, v]) => v && k !== "sort");
  return (
    <div className="admin-toolbar">
      <input
        className="input admin-search"
        type="search"
        placeholder="Search text, captions, places, notes"
        aria-label="Search"
        value={filters.q}
        onChange={set("q")}
      />
      <select className="input" aria-label="Rule" value={filters.reason} onChange={set("reason")}>
        <option value="">Any rule</option>
        {Object.entries(REPORT_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select className="input" aria-label="Place" value={filters.org} onChange={set("org")}>
        <option value="">Any place</option>
        {places.map((p) => <option key={p.orgID} value={p.orgID}>{p.name || "Unnamed place"}</option>)}
      </select>
      {tab === "decided" && (
        <select className="input" aria-label="Decision" value={filters.action} onChange={set("action")}>
          <option value="">Any decision</option>
          {ACTION_LABELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      )}
      <select className="input" aria-label="Sort" value={filters.sort || SORTS[tab][0][0]} onChange={set("sort")}>
        {SORTS[tab].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {active && (
        <button type="button" className="btn btn-outline admin-clear" onClick={() => setFilters(NO_FILTERS)}>Clear</button>
      )}
    </div>
  );
}

/**
 * Moderation for admins (ADMIN_PHONES): open reports, hidden reviews, recent decisions and any
 * review by address, with search, filters and sorting (done on the server). Every decision can be
 * changed later, except deleted copies.
 */
export default function Admin() {
  useTitle("Moderation");
  const { loading, isAdmin } = useAuth();
  const [tab, setTab] = useState("reports");
  const [filters, setFilters] = useState(NO_FILTERS);
  const q = useDebounced(filters.q);
  const [counts, setCounts] = useState(null);
  const [list, setList] = useState(undefined); // undefined = loading, null = failed, else { total, reviews, places }
  const [loadingMore, setLoadingMore] = useState(false);
  const [lookup, setLookup] = useState("");
  const [found, setFound] = useState(null);
  const [finding, setFinding] = useState(false);

  const query = { tab, q, reason: filters.reason, action: tab === "decided" ? filters.action : "", org: filters.org, sort: filters.sort };
  const queryKey = JSON.stringify(query);
  const refreshCounts = () => admin.counts().then(setCounts).catch(() => {});

  useEffect(() => {
    if (!isAdmin) return;
    refreshCounts();
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setList(undefined);
    admin
      .cases(JSON.parse(queryKey))
      .then((page) => !cancelled && setList(page))
      .catch((err) => {
        if (cancelled) return;
        toast.error(err.message);
        setList(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, queryKey]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await admin.cases({ ...query, offset: list.reviews.length });
      setList((l) => ({ ...l, reviews: [...l.reviews, ...page.reviews] }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  async function find(e) {
    e.preventDefault();
    const address = lookup.trim().split("/").pop()?.split("?")[0]; // an address or an explorer link
    if (!address) return;
    setFinding(true);
    try {
      setFound(await admin.review(address));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setFinding(false);
    }
  }

  // A decision updates the card in place (it stays until the list reloads) and the tab counts.
  const onDecided = (updated) => {
    setFound((f) => (f?.reviewID === updated.reviewID ? updated : f));
    setList((l) => l && { ...l, reviews: l.reviews.map((r) => (r.reviewID === updated.reviewID ? updated : r)) });
    refreshCounts();
  };

  const switchTab = (key) => {
    setTab(key);
    setFilters((f) => ({ ...f, action: "", sort: "" })); // keep search, rule and place across tabs
  };

  if (loading) return <LoadingPage />;
  if (!isAdmin) return <NotFound />;

  const filtered = Object.entries(filters).some(([k, v]) => v && k !== "sort");
  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
        <div style={{ maxWidth: 1200, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ fontSize: "clamp(28px, 4vw, 38px)" }}>Moderation</h1>
          <p className="lede">
            Every decision here appears in the public <Link to="/moderation" style={{ color: "var(--mint)" }}>moderation log</Link> with your note. Reporters aren't shown, even here.
          </p>
          <form className="admin-find" onSubmit={find}>
            <input className="input" placeholder="Find a review by its on-chain address" value={lookup} onChange={(e) => setLookup(e.target.value)} aria-label="Review address" />
            <button type="submit" className="btn btn-bright" disabled={finding}>{finding ? "Finding…" : "Find"}</button>
          </form>
        </div>
      </section>

      <div className="content-wide">
        <section style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }} aria-label="Reviews">
          {found && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <h2 style={{ fontSize: 20 }}>Found review</h2>
                <button type="button" className="btn btn-outline" style={{ minHeight: 34 }} onClick={() => setFound(null)}>Close</button>
              </div>
              <Case review={found} onDecided={onDecided} />
            </>
          )}
          <div className="admin-tabs" role="tablist" aria-label="Lists">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => switchTab(key)}>
                {label}
                {counts && <span className="admin-tab-count">{counts[key]}</span>}
              </button>
            ))}
          </div>
          <Toolbar tab={tab} filters={filters} setFilters={setFilters} places={list?.places ?? []} />
          {list && (
            <p className="small muted" style={{ margin: 0 }}>
              {filtered ? `${list.total} matching` : `${list.total} ${list.total === 1 ? "review" : "reviews"}`}
              {tab === "hidden" && " · Show a review again if it was hidden by mistake. Deleted copies can't be brought back."}
              {tab === "decided" && " · Each with its current state: hide one you kept, or show one you hid."}
              {filters.q && list.total > 0 && " · Search covers the first 200 in this tab."}
            </p>
          )}
          {list === undefined ? (
            <Spinner label="Loading" />
          ) : list === null ? (
            <p className="card empty">This list couldn't be loaded.</p>
          ) : list.reviews.length === 0 ? (
            <p className="card empty">{filtered ? "Nothing matches these filters." : EMPTY[tab]}</p>
          ) : (
            list.reviews.map((r) => <Case key={r.reviewID} review={r} onDecided={onDecided} />)
          )}
          {list && list.reviews.length < list.total && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: "center" }} disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </section>

        <aside className="side">
          <InfoPanel title="How to decide" hint="Keep, hide, delete copies">
          <ul className="rules-list">
            <li><strong>Keep</strong> anything that doesn't break a rule, however negative, harsh or disputed.</li>
            <li><strong>Hide</strong> when it clearly breaks one of the rules. The rating still counts; you can show it again later from the Hidden tab.</li>
            <li><strong>Hide and delete copies</strong> only for someone's personal details or illegal content. It's final.</li>
            <li>The note is public. Say what rule it broke, never what it said.</li>
          </ul>
          </InfoPanel>
        </aside>
      </div>
    </div>
  );
}
