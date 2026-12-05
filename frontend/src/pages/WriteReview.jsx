import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { StarInput } from "../components/Stars.jsx";
import Uploader from "../components/Uploader.jsx";
import { LoadingPage } from "../components/Spinner.jsx";
import TopBar from "../components/TopBar.jsx";
import { BackIcon, InfoIcon } from "../components/Icons.jsx";
import { newIdempotencyKey, orgs, reviews as reviewsApi, uploadMedia } from "../lib/api.js";
import { formatDate, formatRating, reviewCountLabel } from "../lib/format.js";
import { MEDIA, PER_KIND, TEXT_MAX, mimeOf } from "../lib/media.js";
import { compressImage } from "../lib/prepareMedia.js";
import { useAuth } from "../lib/session.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";
import NotFound from "./NotFound.jsx";

export default function WriteReview() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, signedIn, needsPhone, loading } = useAuth();
  const { setFocus } = useOutletContext();
  const [org, setOrg] = useState(undefined);
  const [eligibility, setEligibility] = useState(null);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [items, setItems] = useState([]);
  const [agreed, setAgreed] = useState(false);
  const [stage, setStage] = useState(null); // null | "Preparing photos…" | "Uploading… 42%" | "Saving your review…"
  const [error, setError] = useState(null);
  // One key per submission: retrying the same review reuses it, so it can't be posted twice.
  const idempotencyKey = useRef(null);
  useTitle(org ? `Review ${org.name}` : "Write a review");

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    Promise.all([orgs.byId(id), reviewsApi.eligibility(id)])
      .then(([o, e]) => {
        if (cancelled) return;
        setOrg(o);
        setEligibility(e);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404 || err.status === 400) setOrg(null);
        else setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, signedIn]);

  // Keep the place in view on the map while writing.
  useEffect(() => {
    if (org?.loc_lat == null) return;
    setFocus({ center: { lat: Number(org.loc_lat), lng: Number(org.loc_long) }, zoom: 16, orgId: org.orgID });
  }, [org?.orgID, org?.loc_lat, org?.loc_long, setFocus]); // eslint-disable-line react-hooks/exhaustive-deps

  const here = `/place/${id}/review`;
  if (loading) return <LoadingPage label="Checking sign-in" />;
  if (needsPhone) return <Navigate to={`/addphone?next=${encodeURIComponent(here)}`} replace />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(here)}`} replace />;
  if (org === null) return <NotFound inPanel message="We couldn't find that place." />;
  if (org === undefined) return error ? <NotFound inPanel message={error} /> : <LoadingPage label="Loading" />;

  const blocked = eligibility && !eligibility.canReview;
  const busy = stage !== null;
  const updating = Boolean(eligibility?.current && eligibility.canReview);
  const edit = (setter) => (value) => {
    idempotencyKey.current = null; // changed content = a new submission
    setter(value);
  };

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const body = text.trim();
    if (!rating) return setError("Choose a star rating.");
    if (!body) return setError("Write a few words about your experience.");
    if (!agreed) return setError("Tick the box to confirm you understand the review is permanent.");

    idempotencyKey.current = idempotencyKey.current || newIdempotencyKey();
    try {
      // Text first: a problem there is cheaper to fix before any upload starts.
      setStage("Checking your review…");
      await reviewsApi.check(body, items.map((i) => i.caption.trim()).filter(Boolean));
      // Photos are resized and re-encoded first: much smaller uploads, and no location metadata.
      setStage(items.some((i) => i.kind === "images") ? "Preparing photos…" : "Uploading…");
      const prepared = await Promise.all(
        items.map(async (i) => ({ ...i, upload: i.kind === "images" ? await compressImage(i.file, mimeOf(i.file)) : i.file }))
      );
      const tooBig = prepared.find((i) => i.kind === "images" && i.upload.size > MEDIA.images.maxMB * 1024 * 1024);
      if (tooBig) throw new Error(`${tooBig.file.name} is still larger than ${MEDIA.images.maxMB} MB after compression.`);

      setStage(items.length ? "Uploading… 0%" : "Saving your review…");
      const cids = await uploadMedia(
        prepared.map((i) => i.upload),
        mimeOf,
        (fraction) => setStage(`Uploading… ${Math.round(fraction * 100)}%`)
      );
      const media = { images: [], videos: [], audios: [] };
      prepared.forEach((i, n) => media[i.kind].push({ cid: cids[n], caption: i.caption.trim() }));

      setStage("Saving your review…");
      await reviewsApi.post({ org: id, rating, text: body, ...media }, idempotencyKey.current);
      toast.success(updating ? "Your updated review is recorded." : "Your review is recorded. It's now set in stone.");
      navigate(`/place/${id}`);
    } catch (err) {
      setError(err.message || "Couldn't post your review. Please try again.");
      setStage(null);
    }
  }

  return (
    <>
      <section className="slab">
        <TopBar />
        <Link to={`/place/${id}`} className="back-link">
          <BackIcon />Back to {org.name}
        </Link>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h1 style={{ fontSize: "clamp(28px, 3.4vw, 36px)" }}>{updating ? "Update your review" : "Write a review"}</h1>
          <span style={{ color: "var(--on-ink-muted)", fontSize: 15 }}>
            {org.name}
            {org.ratingCount ? ` · ★ ${formatRating(org.ratingAverage)} from ${reviewCountLabel(org.ratingCount)}` : ""}
          </span>
        </div>
      </section>

      <form className="content write-form" onSubmit={submit} noValidate>
        <div className="card-soft before-post">
          <h2 style={{ fontSize: 16 }}>Before you post</h2>
          <ul>
            <li><strong>Follow the rules.</strong> No sexual content, hate, threats or illegal content. Reviews are checked before they're posted, and one that breaks the rules can be hidden after a report (it's <Link to="/moderation">logged publicly</Link>).</li>
            <li><strong>It's permanent.</strong> Once recorded on-chain, a review can't be edited or deleted, even by you.</li>
            <li><strong>One current review per place.</strong> You can post an updated review 30 days after your last one. It replaces your rating; the earlier review stays visible, marked as earlier.</li>
            <li><strong>Leave out personal details.</strong> No names, phone numbers or ID numbers, yours or anyone else's.</li>
          </ul>
        </div>
        {updating && (
          <div className="notice" role="note">
            <InfoIcon />
            <span>
              You reviewed this place on {formatDate(eligibility.current.time)} (★ {eligibility.current.rating}). Your new review becomes your current one and replaces that rating. The earlier review stays visible, marked as earlier.
            </span>
          </div>
        )}
        {blocked && (
          <div className="notice warn" role="alert">
            <InfoIcon />
            <span>
              You reviewed this place on {formatDate(eligibility.current.time)}. You can post an updated review from {formatDate(eligibility.nextAllowedAt)}.
            </span>
          </div>
        )}

        <fieldset disabled={blocked || busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 22, minWidth: 0 }}>
          <div className="field">
            <span className="label" id="rating-label">Your rating</span>
            <StarInput value={rating} onChange={edit(setRating)} />
          </div>

          <div className="field">
            <label className="label" htmlFor="review-text">What happened?</label>
            <textarea
              id="review-text"
              className="textarea"
              maxLength={TEXT_MAX}
              value={text}
              onChange={(e) => edit(setText)(e.target.value)}
              placeholder="Describe your visit: what went well, what didn't."
            />
            <span className="field-hint" style={{ alignSelf: "flex-end" }}>{TEXT_MAX - text.length} characters left</span>
          </div>

          <div className="field">
            <span className="label">
              Photos, video or audio <span className="muted" style={{ fontWeight: 400 }}>· up to {PER_KIND} of each · video up to {MEDIA.videos.maxSeconds} s</span>
            </span>
            <Uploader items={items} onChange={edit(setItems)} disabled={blocked || busy} />
          </div>

          <label className="check" style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
            <input type="checkbox" checked={agreed} onChange={(e) => edit(setAgreed)(e.target.checked)} />
            I understand this review will be recorded permanently and can't be edited or deleted.
          </label>
        </fieldset>

        {error && <p className="field-error" role="alert" style={{ margin: 0 }}>{error}</p>}

        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <button type="submit" className="btn btn-primary btn-lg" disabled={blocked || busy}>
            {updating ? "Post updated review" : "Post review"}
          </button>
          {stage && (
            <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 6 }} aria-live="polite">
              <span className="small muted">{stage}</span>
              {stage.startsWith("Uploading…") && (
                <span className="progress"><span style={{ width: `${parseInt(stage.replace(/\D/g, "") || "0", 10)}%` }} /></span>
              )}
            </div>
          )}
        </div>
      </form>
    </>
  );
}
