import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import RatingBreakdown from "../components/RatingBreakdown.jsx";
import ReviewCard from "../components/ReviewCard.jsx";
import TopBar from "../components/TopBar.jsx";
import Spinner, { LoadingPage } from "../components/Spinner.jsx";
import { Stars } from "../components/Stars.jsx";
import { CloseIcon, PlusIcon } from "../components/Icons.jsx";
import { orgs, reviews as reviewsApi } from "../lib/api.js";
import { formatDate, formatRating, reviewCountLabel } from "../lib/format.js";
import { groupReviews } from "../lib/reviews.js";
import { useAuth } from "../lib/session.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";
import NotFound from "./NotFound.jsx";

const isWebUrl = (url) => /^https?:\/\//i.test(url ?? "");

const SORTS = [["newest", "Newest first"], ["oldest", "Oldest first"], ["highest", "Highest rated"], ["lowest", "Lowest rated"]];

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
          You reviewed this on {formatDate(eligibility.current.time)}.
          <br />
          You can update it from {formatDate(eligibility.nextAllowedAt)}.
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
  const { setFocus } = useOutletContext();
  const [org, setOrg] = useState(undefined); // undefined = loading, null = not found
  const [list, setList] = useState(null);
  const [nextBefore, setNextBefore] = useState(null);
  const [nextOffset, setNextOffset] = useState(null);
  const [total, setTotal] = useState(null); // filtered lists only
  const [breakdown, setBreakdown] = useState(null);
  // The star filter and sort live in the URL (?rating=1&sort=lowest), so a filtered view can be shared.
  const [params, setParams] = useSearchParams();
  const rating = [1, 2, 3, 4, 5].find((n) => String(n) === params.get("rating")) ?? null;
  const sort = SORTS.some(([key]) => key === params.get("sort")) ? params.get("sort") : "newest";
  const filtered = rating !== null || sort !== "newest";
  const setView = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "newest") next.delete(key);
      else next.set(key, String(value));
    }
    setParams(next, { replace: true });
  };
  const [loadingMore, setLoadingMore] = useState(false);
  const [eligibility, setEligibility] = useState(null);
  useTitle(org?.name);

  useEffect(() => {
    let cancelled = false;
    setOrg(undefined);
    setEligibility(null);
    setBreakdown(null);
    (async () => {
      try {
        const o = await orgs.byId(id);
        if (cancelled) return;
        setOrg(o);
        if (o.ratingCount) reviewsApi.breakdown(id).then((b) => !cancelled && setBreakdown(b)).catch(() => {});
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

  // The list: reloaded when the place, the star filter or the sort changes.
  useEffect(() => {
    let cancelled = false;
    setList(null);
    reviewsApi
      .byOrg(id, { rating: rating ?? undefined, sort })
      .then((page) => {
        if (cancelled) return;
        setList(page.reviews);
        setNextBefore(page.nextBefore);
        setNextOffset(page.nextOffset ?? null);
        setTotal(page.total ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status !== 404 && err.status !== 400) toast.error(err.message);
        setList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [id, rating, sort]);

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
  // Point the map at this place.
  useEffect(() => {
    if (org?.loc_lat == null) return;
    setFocus({ center: { lat: Number(org.loc_lat), lng: Number(org.loc_long) }, zoom: 16, orgId: org.orgID });
  }, [org?.orgID, org?.loc_lat, org?.loc_long, setFocus]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await reviewsApi.byOrg(id, nextOffset !== null ? { offset: nextOffset, rating: rating ?? undefined, sort } : { before: nextBefore });
      setList((old) => [...old, ...page.reviews]);
      setNextBefore(page.nextBefore);
      setNextOffset(page.nextOffset ?? null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (org === null) return <NotFound inPanel message="We couldn't find that place. The link may be wrong." />;
  if (org === undefined) return <LoadingPage label="Loading place" />;


  return (
    <>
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
                {breakdown && <RatingBreakdown breakdown={breakdown} active={rating} onPick={(star) => setView({ rating: star })} />}
              </>
            ) : (
              <span style={{ color: "var(--on-ink-muted)" }}>No reviews yet. Be the first.</span>
            )}
            <ReviewAction orgId={org.orgID} eligibility={eligibility} />
          </div>
        </section>

        <section className="content" aria-labelledby="reviews-heading">
          <div className="section-head reviews-head">
            <h2 id="reviews-heading">Reviews</h2>
            <span className="small muted">
              {filtered
                ? `${total ?? "…"} ${total === 1 ? "review" : "reviews"}${rating ? ` with ${rating} ${rating === 1 ? "star" : "stars"}` : ""} · each person's latest only`
                : "each person's latest review counts"}
            </span>
            <div className="reviews-controls">
              {rating && (
                <button type="button" className="filter-chip" onClick={() => setView({ rating: null })} aria-label={`Remove the ${rating}-star filter`}>
                  ★ {rating} only <CloseIcon size={12} />
                </button>
              )}
              {(org.ratingCount > 1 || filtered) && (
                <select className="input sort-select" aria-label="Sort reviews" value={sort} onChange={(e) => setView({ sort: e.target.value })}>
                  {SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              )}
            </div>
          </div>
          {list === null ? (
            <div className="empty"><Spinner label="Loading reviews" /></div>
          ) : grouped.length === 0 ? (
            <p className="empty">
              {filtered ? (
                <>No reviews with {rating} {rating === 1 ? "star" : "stars"}. <button type="button" className="link-button" onClick={() => setView({ rating: null })}>Show all reviews</button></>
              ) : (
                "No reviews yet. What was your experience here?"
              )}
            </p>
          ) : (
            grouped.map((review) => <ReviewCard key={review.reviewID} review={review} />)
          )}
          {(nextBefore || nextOffset !== null) && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: "center" }} disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more reviews"}
            </button>
          )}
        </section>
    </>
  );
}
