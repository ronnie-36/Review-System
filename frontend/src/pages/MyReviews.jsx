import { useEffect, useMemo, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { toast } from "react-toastify";
import ProfileCard from "../components/ProfileCard.jsx";
import SessionsPanel from "../components/SessionsPanel.jsx";
import InfoPanel from "../components/InfoPanel.jsx";
import ReviewCard from "../components/ReviewCard.jsx";
import TopBar from "../components/TopBar.jsx";
import Spinner, { LoadingPage } from "../components/Spinner.jsx";
import { reviews as reviewsApi } from "../lib/api.js";
import { maskPhone } from "../lib/format.js";
import { groupByPlace } from "../lib/reviews.js";
import { useAuth } from "../lib/session.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";

export default function MyReviews() {
  useTitle("My reviews");
  const { user, signedIn, needsPhone, loading } = useAuth();
  const [list, setList] = useState(null);
  const [nextBefore, setNextBefore] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const places = useMemo(() => (list ? groupByPlace(list) : []), [list]);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    reviewsApi
      .mine()
      .then((page) => {
        if (cancelled) return;
        setList(page.reviews);
        setNextBefore(page.nextBefore);
      })
      .catch((err) => {
        if (cancelled) return;
        toast.error(err.message);
        setList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await reviewsApi.mine({ before: nextBefore });
      setList((old) => [...old, ...page.reviews]);
      setNextBefore(page.nextBefore);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (loading) return <LoadingPage label="Checking sign-in" />;
  if (needsPhone) return <Navigate to="/addphone?next=/me" replace />;
  if (!user) return <Navigate to="/login?next=/me" replace />;

  const counted = list?.filter((r) => r.current !== false).length ?? 0;

  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
        <div style={{ maxWidth: 1200, width: "100%", margin: "0 auto", paddingTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ fontSize: "clamp(30px, 4vw, 40px)" }}>My reviews</h1>
          <p className="lede">
            Signed in{user.phone ? ` with ${maskPhone(user.phone)}` : ""}
            {list?.length ? ` · ${list.length}${nextBefore ? "+" : ""} ${list.length === 1 ? "review" : "reviews"} of ${places.length}${nextBefore ? "+" : ""} ${places.length === 1 ? "place" : "places"}` : ""}
          </p>
        </div>
      </section>

      <div className="content-wide">
        <section style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-label="Your reviews">
          {list === null ? (
            <div className="empty"><Spinner label="Loading your reviews" /></div>
          ) : list.length === 0 ? (
            <div className="card empty">
              <p style={{ marginTop: 0 }}>You haven't reviewed anywhere yet.</p>
              <Link to="/" className="btn btn-primary">Find a place on the map</Link>
            </div>
          ) : (
            places.map((review) => <ReviewCard key={review.reviewID} review={review} place mine />)
          )}
          {nextBefore && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: "center" }} disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </section>

        <aside className="side">
        <ProfileCard />
        <InfoPanel title="Your identity stays private" hint="Your name and number never show">
          <p className="small" style={{ margin: 0, color: "var(--text-2)" }}>
            Other people see your reviews with your username or generated name, never your real name or number. On-chain, your reviews are signed by a random-looking ID that can't be traced back to you.
          </p>
          <p className="small" style={{ margin: 0, color: "var(--text-2)" }}>
            Changed your mind about a place? You can post an updated review 30 days after your last one. Your new review replaces your earlier rating, and the earlier one stays visible.
          </p>
          {list && list.length > 0 && <p className="small muted" style={{ margin: 0 }}>{counted} of these count toward a place's rating.</p>}
        </InfoPanel>
        <SessionsPanel />
        </aside>
      </div>
    </div>
  );
}
