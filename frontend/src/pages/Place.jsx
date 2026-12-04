import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import MapPanel from "../components/MapPanel.jsx";
import ReviewCard from "../components/ReviewCard.jsx";
import TopBar from "../components/TopBar.jsx";
import Spinner, { LoadingPage } from "../components/Spinner.jsx";
import { Stars } from "../components/Stars.jsx";
import { PlusIcon } from "../components/Icons.jsx";
import { orgs, reviews as reviewsApi } from "../lib/api.js";
import { formatDate, formatRating, reviewCountLabel } from "../lib/format.js";
import { groupReviews } from "../lib/reviews.js";
import { useAuth } from "../lib/session.jsx";
import { usePlaceSelection, useTitle } from "../lib/usePlaceSelection.js";
import NotFound from "./NotFound.jsx";

const isWebUrl = (url) => /^https?:\/\//i.test(url ?? "");

/** The "Write a review" button, depending on who's looking. */
function ReviewAction({ orgId, eligibility }) {
  const { signedIn, needsPhone, loading } = useAuth();
  const target = `/place/${orgId}/review`;
  if (loading) return null;
  if (needsPhone) {
    return (
      <div className="rating-cta">
        <Link to={`/addphone?next=${encodeURIComponent(target)}`} className="btn btn-bright btn-lg">Add your phone to review</Link>
        <span className="note">Every account verifies one phone number.</span>
      </div>
    );
  }
  if (!signedIn) {
    return (
      <div className="rating-cta">
        <Link to={`/login?next=${encodeURIComponent(target)}`} className="btn btn-bright btn-lg"><PlusIcon />Write a review</Link>
        <span className="note">You'll sign in first.</span>
      </div>
    );
  }
  if (!eligibility) return <div className="rating-cta"><Spinner label="Checking" /></div>;
  if (!eligibility.canReview) {
    return (
      <div className="rating-cta">
        <button type="button" className="btn btn-bright btn-lg" disabled>Update your review</button>
        <span className="note">
          You reviewed this place on {formatDate(eligibility.current.time)}. You can post an updated review from {formatDate(eligibility.nextAllowedAt)}.
        </span>
      </div>
    );
  }
  return (
    <div className="rating-cta">
      <Link to={target} className="btn btn-bright btn-lg">
        <PlusIcon />
        {eligibility.current ? "Update your review" : "Write a review"}
      </Link>
      {eligibility.current && <span className="note">Your current review: ★ {eligibility.current.rating}</span>}
    </div>
  );
}

export default function Place() {
  const { id } = useParams();
  const { signedIn } = useAuth();
  const { select } = usePlaceSelection();
  const [org, setOrg] = useState(undefined); // undefined = loading, null = not found
  const [list, setList] = useState(null);
  const [nextBefore, setNextBefore] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [eligibility, setEligibility] = useState(null);
  useTitle(org?.name);

  useEffect(() => {
    let cancelled = false;
    setOrg(undefined);
    setList(null);
    setEligibility(null);
    (async () => {
      try {
        const [o, page] = await Promise.all([orgs.byId(id), reviewsApi.byOrg(id)]);
        if (cancelled) return;
        setOrg(o);
        setList(page.reviews);
        setNextBefore(page.nextBefore);
      } catch (err) {
        if (cancelled) return;
        if (err.status === 404 || err.status === 400) setOrg(null);
        else {
          toast.error(err.message);
          setOrg((o) => o ?? null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    reviewsApi
      .eligibility(id)
      .then((e) => !cancelled && setEligibility(e))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, signedIn]);

  const grouped = useMemo(() => (list ? groupReviews(list) : []), [list]);
  const center = useMemo(
    () => (org?.loc_lat != null ? { lat: Number(org.loc_lat), lng: Number(org.loc_long) } : undefined),
    [org?.loc_lat, org?.loc_long]
  );

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await reviewsApi.byOrg(id, { before: nextBefore });
      setList((old) => [...old, ...page.reviews]);
      setNextBefore(page.nextBefore);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (org === null) return <NotFound message="We couldn't find that place. It may have been typed wrong." />;
  if (org === undefined) return <LoadingPage label="Loading place" />;

  return (
    <div className="atlas">
      <MapPanel key="place-map" center={center} zoom={16} selectedOrgId={org.orgID} onSelect={select} />
      <main className="atlas-panel">
        <section className="slab">
          <TopBar />
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h1 style={{ fontSize: "clamp(30px, 4vw, 40px)" }}>{org.name}</h1>
            <span style={{ color: "var(--on-ink-muted)", fontSize: 15 }}>
              {[org.address, org.phone].filter(Boolean).join(" · ")}
              {isWebUrl(org.website) && (
                <>
                  {" · "}
                  <a href={org.website} target="_blank" rel="noreferrer">Website</a>
                </>
              )}
            </span>
          </div>
          <div className="rating-block">
            {org.ratingCount ? (
              <>
                <span className="rating-big">{formatRating(org.ratingAverage)}</span>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <Stars value={org.ratingAverage} color="#5fd0c2" empty="#3b4c53" />
                  <span style={{ fontSize: 14, color: "var(--on-ink-muted)" }}>{reviewCountLabel(org.ratingCount)}, set in stone</span>
                </div>
              </>
            ) : (
              <span style={{ color: "var(--on-ink-muted)" }}>No reviews yet. Be the first.</span>
            )}
            <ReviewAction orgId={org.orgID} eligibility={eligibility} />
          </div>
        </section>

        <section className="content" aria-labelledby="reviews-heading">
          <div className="section-head">
            <h2 id="reviews-heading">Reviews</h2>
            <span className="small muted">newest first · each person's latest review counts</span>
          </div>
          {list === null ? (
            <div className="empty"><Spinner label="Loading reviews" /></div>
          ) : grouped.length === 0 ? (
            <p className="empty">No reviews yet. What was your experience here?</p>
          ) : (
            grouped.map((review) => <ReviewCard key={review.reviewID} review={review} />)
          )}
          {nextBefore && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: "center" }} disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more reviews"}
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
