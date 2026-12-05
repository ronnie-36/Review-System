import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "react-toastify";
import Avatar from "../components/Avatar.jsx";
import InfoPanel from "../components/InfoPanel.jsx";
import ReviewCard from "../components/ReviewCard.jsx";
import TopBar from "../components/TopBar.jsx";
import Spinner, { LoadingPage } from "../components/Spinner.jsx";
import { profiles } from "../lib/api.js";
import { explorerUrl } from "../lib/format.js";
import { displayName } from "../lib/identity.js";
import { groupByPlace } from "../lib/reviews.js";
import { useTitle } from "../lib/usePlaceSelection.js";
import NotFound from "./NotFound.jsx";

/** A reviewer's public profile: their pseudonym or username and their reviews. Nothing personal. */
export default function Profile() {
  const { address } = useParams();
  const [profile, setProfile] = useState(undefined); // undefined = loading, null = not found
  const [loadingMore, setLoadingMore] = useState(false);
  const name = profile ? displayName(profile.address, profile.username) : null;
  useTitle(name);

  useEffect(() => {
    let cancelled = false;
    setProfile(undefined);
    profiles
      .get(address)
      .then((p) => !cancelled && setProfile(p))
      .catch((err) => {
        if (cancelled) return;
        if (err.status !== 404 && err.status !== 400) toast.error(err.message);
        setProfile(null);
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  const places = useMemo(() => (profile ? groupByPlace(profile.reviews) : []), [profile]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await profiles.get(address, { before: profile.nextBefore });
      setProfile((p) => ({ ...p, reviews: [...p.reviews, ...page.reviews], nextBefore: page.nextBefore }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (profile === null) return <NotFound message="We couldn't find that profile." />;
  if (profile === undefined) return <LoadingPage label="Loading profile" />;

  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
        <div className="profile-head">
          <Avatar address={profile.address} size={72} />
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            <h1 style={{ fontSize: "clamp(28px, 4vw, 38px)", overflowWrap: "anywhere" }}>{name}</h1>
            <span className="lede">
              {profile.reviewCount} {profile.reviewCount === 1 ? "review" : "reviews"}
              {profile.username ? "" : " · pseudonymous reviewer"}
            </span>
          </div>
        </div>
      </section>

      <div className="content-wide">
        <section style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-label="Reviews">
          {places.length === 0 ? (
            <p className="card empty">No reviews yet.</p>
          ) : (
            places.map((review) => <ReviewCard key={review.reviewID} review={review} place />)
          )}
          {profile.nextBefore && (
            <button type="button" className="btn btn-outline" style={{ alignSelf: "center" }} disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
          {loadingMore && <Spinner label="Loading more" />}
        </section>

        <aside className="side">
          <InfoPanel title="About profiles" hint="No names or numbers, ever">
          <p className="small" style={{ margin: 0 }}>
            Profiles show reviews only. Starstone never shows anyone's name or phone number. Each reviewer is a random-looking account on the blockchain{profile.username ? " that has chosen a username" : ", shown here with a generated name"}.
          </p>
          <a className="small" href={explorerUrl(profile.address)} target="_blank" rel="noreferrer">View this account on-chain</a>
          </InfoPanel>
        </aside>
      </div>
    </div>
  );
}
