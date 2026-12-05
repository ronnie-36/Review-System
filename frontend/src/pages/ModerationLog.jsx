import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import TopBar from "../components/TopBar.jsx";
import Spinner, { LoadingPage } from "../components/Spinner.jsx";
import { moderation } from "../lib/api.js";
import { explorerUrl, formatDate, shortAddress } from "../lib/format.js";
import { NEVER, REPORT_REASONS } from "../lib/reports.js";
import { useTitle } from "../lib/usePlaceSelection.js";

const ACTIONS = { hide: "Hidden", restore: "Shown again", keep: "Kept", remove: "Copies deleted" };

function Entry({ entry }) {
  return (
    <article className="card log-entry" id={entry.reviewID}>
      <div className="log-entry-head">
        <span className={`log-badge is-${entry.action}`}>{ACTIONS[entry.action] ?? entry.action}</span>
        <span className="muted">{formatDate(entry.time)}</span>
        {entry.reportCount > 0 && (
          <span className="muted">· after {entry.reportCount} {entry.reportCount === 1 ? "report" : "reports"}</span>
        )}
      </div>
      <div style={{ fontWeight: 600 }}>
        {entry.org ? (
          <>A review of <Link to={`/place/${entry.org.orgID}`}>{entry.org.name || "a place"}</Link></>
        ) : (
          "A review"
        )}
        {entry.label && <span className="muted" style={{ fontWeight: 400 }}> · {entry.label}</span>}
      </div>
      <p className="log-note">{entry.note}</p>
      <a className="proof-link" href={explorerUrl(entry.reviewID)} target="_blank" rel="noreferrer">
        The review on-chain · {shortAddress(entry.reviewID)}
      </a>
    </article>
  );
}

/** The public moderation log: every hide, restore and "kept" decision, and the rules. */
export default function ModerationLog() {
  useTitle("Moderation log");
  const [params] = useSearchParams();
  const review = params.get("review") || undefined;
  const [log, setLog] = useState(undefined);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLog(undefined);
    moderation
      .log({ review })
      .then((l) => !cancelled && setLog(l))
      .catch((err) => {
        if (cancelled) return;
        toast.error(err.message);
        setLog(null);
      });
    return () => {
      cancelled = true;
    };
  }, [review]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await moderation.log({ review, before: log.nextBefore });
      setLog((l) => ({ ...l, entries: [...l.entries, ...page.entries], nextBefore: page.nextBefore }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (log === undefined) return <LoadingPage label="Loading the moderation log" />;

  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
        <div style={{ maxWidth: 1200, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ fontSize: "clamp(28px, 4vw, 38px)" }}>Moderation log</h1>
          <p className="lede">
            Every time Starstone hides a review, shows one again, or keeps one after a report, it's recorded here. Reviews stay recorded on-chain whatever happens.
          </p>
        </div>
        {log && (
          <div className="log-totals">
            <div><strong>{log.totals.reports}</strong><span>reports received</span></div>
            <div><strong>{log.totals.hidden}</strong><span>reviews hidden now</span></div>
            <div><strong>{log.totals.kept}</strong><span>reported, but kept</span></div>
          </div>
        )}
      </section>

      <div className="content-wide">
        <section style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-label="Decisions">
          {review && (
            <p className="small" style={{ margin: 0 }}>
              Showing decisions about one review. <Link to="/moderation">Show all</Link>
            </p>
          )}
          {log === null ? (
            <p className="card empty">The log couldn't be loaded. Try again in a moment.</p>
          ) : log.entries.length === 0 ? (
            <p className="card empty">{review ? "No decisions about this review." : "No decisions yet. Nothing has been hidden."}</p>
          ) : (
            log.entries.map((entry) => <Entry key={entry.id} entry={entry} />)
          )}
          {log?.nextBefore && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: "center" }} disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
          {loadingMore && <Spinner label="Loading more" />}
        </section>

        <aside style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card-soft" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ fontSize: 18 }}>When a review is hidden</h2>
            <p className="small" style={{ margin: 0 }}>Only when it breaks one of these rules:</p>
            <ul className="rules-list">
              {Object.values(REPORT_REASONS).map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="small" style={{ margin: 0 }}>
              Anyone signed in can report a review. A person checks each report and records the decision here, with the reason. Reporters are never named.
            </p>
            <p className="small" style={{ margin: 0 }}>
              In serious cases, like someone's phone number or illegal content, Starstone also deletes its own stored copies of the text and media. That's shown here as "Copies deleted".
            </p>
          </div>
          <div className="card-soft" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ fontSize: 18 }}>What never happens</h2>
            <ul className="rules-list">
              {NEVER.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
