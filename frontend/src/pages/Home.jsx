import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import TopBar from "../components/TopBar.jsx";
import Spinner from "../components/Spinner.jsx";
import { formatRating, reviewCountLabel } from "../lib/format.js";
import { useTitle } from "../lib/usePlaceSelection.js";
import { useAuth } from "../lib/session.jsx";

const PAGE = 8;

function SelectedPlace({ place, busy, signedIn }) {
  return (
    <div className="card place-card is-new" aria-live="polite">
      <span className="name">{place.name || "Selected place"}</span>
      <span />
      <span className="small muted">{place.address}</span>
      <span />
      <div style={{ gridColumn: "1 / -1", marginTop: 8 }}>
        {busy ? (
          <span className="small muted" style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>
            <Spinner label="Opening place" /> Opening…
          </span>
        ) : place.unknown && !signedIn ? (
          <span className="small">
            Nobody has reviewed this place yet. <Link to="/login">Sign in</Link> to be the first.
          </span>
        ) : null}
      </div>
    </div>
  );
}

export default function Home() {
  useTitle(null);
  const { signedIn } = useAuth();
  const { nearby, selection, setFocus } = useOutletContext();
  const { selected, busy } = selection;
  const [shown, setShown] = useState(PAGE);

  // No place is highlighted on the home panel.
  useEffect(() => setFocus((f) => (f ? { ...f, orgId: null } : f)), [setFocus]);

  return (
    <>
        <section className="slab">
          <TopBar />
          <h1 style={{ fontSize: "clamp(30px, 4vw, 40px)" }}>Find a place. Read what people recorded.</h1>
          <p className="lede">
            Honest reviews of any place, recorded so nobody can quietly edit or delete them. Pick a place on the map, or search for one.
          </p>
        </section>

        <section className="content" aria-labelledby="nearby-heading">
          {selected && <SelectedPlace place={selected} busy={busy} signedIn={signedIn} />}
          <div className="section-head">
            <h2 id="nearby-heading">Places near you</h2>
            <span className="small muted">on the map now</span>
          </div>

          {nearby === null ? (
            <div className="empty"><Spinner label="Finding places" /></div>
          ) : nearby.length === 0 ? (
            <p className="empty">No reviewed places in this area yet. Pick any place on the map to be the first to review it.</p>
          ) : (
            <>
              {nearby.slice(0, shown).map((org) => (
                <Link key={org.orgID} to={`/place/${org.orgID}`} className={`card place-card${org.ratingCount ? "" : " is-new"}`}>
                  <span className="name">{org.name}</span>
                  {org.ratingCount ? (
                    <span className="score">★ {formatRating(org.ratingAverage)}</span>
                  ) : (
                    <span className="small" style={{ fontWeight: 600, color: "var(--teal)" }}>Be the first to review</span>
                  )}
                  <span className="small muted">{org.address}</span>
                  <span className="small muted" style={{ textAlign: "right" }}>{reviewCountLabel(org.ratingCount)}</span>
                </Link>
              ))}
              {nearby.length > shown && (
                <button type="button" className="btn btn-outline" style={{ alignSelf: "flex-end" }} onClick={() => setShown((n) => n + PAGE)}>
                  Load more places
                </button>
              )}
            </>
          )}
        </section>
        <footer className="site-links home-footer">
          <Link to="/moderation">Moderation log</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </footer>
    </>
  );
}
