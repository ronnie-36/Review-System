import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { StarInput } from "../components/Stars.jsx";
import Uploader from "../components/Uploader.jsx";
import { LoadingPage } from "../components/Spinner.jsx";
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

  const here = `/place/${id}/review`;
  if (loading) return <LoadingPage label="Checking sign-in" />;
  if (needsPhone) return <Navigate to={`/addphone?next=${encodeURIComponent(here)}`} replace />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(here)}`} replace />;
  if (org === null) return <NotFound message="We couldn't find that place." />;
  if (org === undefined) return error ? <NotFound message={error} /> : <LoadingPage label="Loading" />;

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
    <div className="split">
      <aside className="slab" style={{ padding: "28px 40px", gap: 24 }}>
        <Link to={`/place/${id}`} style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--on-ink-muted)", textDecoration: "none", fontWeight: 500 }}>
          <BackIcon />Back to the place
        </Link>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="eyebrow">You're reviewing</span>
          <h2 style={{ fontSize: 30 }}>{org.name}</h2>
          <span style={{ color: "var(--on-ink-muted)", fontSize: 15 }}>
            {org.address}
            {org.ratingCount ? ` · ★ ${formatRating(org.ratingAverage)} from ${reviewCountLabel(org.ratingCount)}` : ""}
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: 20, border: "1px solid var(--ink-line)", borderRadius: "var(--radius)" }}>
          <h3 style={{ fontSize: 17 }}>Before you post</h3>
          <p style={{ margin: 0, fontSize: 15, color: "var(--on-ink-muted)" }}>
            <strong style={{ color: "var(--on-ink)" }}>It's permanent.</strong> Once recorded on-chain, a review can't be edited or deleted, even by you.
          </p>
          <p style={{ margin: 0, fontSize: 15, color: "var(--on-ink-muted)" }}>
            <strong style={{ color: "var(--on-ink)" }}>Leave out personal details.</strong> Don't include names, phone numbers or ID numbers, yours or anyone else's.
          </p>
        </div>
      </aside>

      <form className="content" style={{ maxWidth: 820, gap: 22, padding: "32px 56px" }} onSubmit={submit} noValidate>
        <h1 style={{ fontSize: 32 }}>{updating ? "Update your review" : "Write a review"}</h1>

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
    </div>
  );
}
