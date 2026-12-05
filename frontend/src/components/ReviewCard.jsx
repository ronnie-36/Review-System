import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { explorerUrl, formatDate, shortAddress } from "../lib/format.js";
import { useAuth } from "../lib/session.jsx";
import useFallbackUrl from "../lib/useFallbackUrl.js";
import { FlagIcon, HiddenIcon, StarSealIcon } from "./Icons.jsx";
import ReportDialog from "./ReportDialog.jsx";
import Lightbox from "./Lightbox.jsx";
import Avatar from "./Avatar.jsx";
import { displayName } from "../lib/identity.js";

function Photo({ item, onOpen }) {
  const [src, onError] = useFallbackUrl(item);
  return (
    <figure>
      <button type="button" className="media-button" onClick={onOpen} aria-label={item.caption ? `View photo: ${item.caption}` : "View photo"}>
        <img src={src} onError={onError} alt={item.caption || "Photo from the review"} loading="lazy" />
      </button>
      {item.caption && <figcaption>{item.caption}</figcaption>}
    </figure>
  );
}

/** A video thumbnail (its first frame) with a play badge; it plays in the viewer. */
function Video({ item, onOpen }) {
  const [src, onError] = useFallbackUrl(item);
  return (
    <figure>
      <button type="button" className="media-button media-video" onClick={onOpen} aria-label={item.caption ? `Play video: ${item.caption}` : "Play video"}>
        <video key={src} src={`${src}#t=0.1`} muted playsInline preload="metadata" onError={onError} tabIndex={-1} />
        <span className="media-play" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>
        </span>
      </button>
      {item.caption && <figcaption>{item.caption}</figcaption>}
    </figure>
  );
}

function Audio({ item }) {
  const [src, onError] = useFallbackUrl(item);
  return (
    <figure style={{ maxWidth: 280 }}>
      <audio controls preload="none" key={src}>
        <source src={src} onError={onError} />
      </audio>
      {item.caption && <figcaption>{item.caption}</figcaption>}
    </figure>
  );
}

/** Report: signed-in people with a verified phone; others are sent to sign in first. */
function ReportButton({ reviewID }) {
  const { signedIn, needsPhone } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const onClick = () => {
    if (signedIn) return setOpen(true);
    const next = encodeURIComponent(location.pathname + location.search);
    toast.info("Sign in to report a review.");
    navigate(needsPhone ? `/addphone?next=${next}` : `/login?next=${next}`);
  };
  return (
    <>
      <button type="button" className="report-button" onClick={onClick}>
        <FlagIcon />
        Report
      </button>
      {open && <ReportDialog reviewID={reviewID} onClose={() => setOpen(false)} />}
    </>
  );
}

/** What's shown instead of a hidden review's content. */
function HiddenNote({ review }) {
  return (
    <div className="hidden-note">
      <HiddenIcon />
      <div>
        <strong>Hidden by Starstone: {review.hidden.label.toLowerCase()}</strong>
        <p>
          Hidden on {formatDate(review.hidden.at)}.{" "}
          {review.hidden.contentRemoved ? "Starstone also deleted its stored copies. " : ""}
          It's still recorded on-chain and its rating still counts.{" "}
          <Link to={`/moderation?review=${review.reviewID}`}>See the decision</Link>
        </p>
      </div>
    </div>
  );
}

function Body({ review, canReport }) {
  const { user } = useAuth() ?? {};
  // Not on your own reviews (the author is your public on-chain account).
  const reportable = canReport && !review.hidden && !review.contentUnavailable && review.author !== user?.authorAddress;
  const media = review.images.length + review.videos.length + review.audios.length;
  const [viewing, setViewing] = useState(null); // index into `visual` open in the viewer
  const visual = [
    ...review.images.map((m) => ({ ...m, kind: "image" })),
    ...review.videos.map((m) => ({ ...m, kind: "video" })),
  ];
  return (
    <>
      {review.hidden ? (
        <HiddenNote review={review} />
      ) : review.contentUnavailable ? (
        <p className="review-text muted" style={{ fontStyle: "italic" }}>
          This review's text couldn't be loaded or verified right now. Its rating is recorded on-chain.
        </p>
      ) : (
        <p className="review-text">{review.text}</p>
      )}
      {media > 0 && (
        <div className="media-strip">
          {review.images.map((m, i) => <Photo key={m.cid} item={m} onOpen={() => setViewing(i)} />)}
          {review.videos.map((m, i) => <Video key={m.cid} item={m} onOpen={() => setViewing(review.images.length + i)} />)}
          {review.audios.map((m) => <Audio key={m.cid} item={m} />)}
        </div>
      )}
      {viewing !== null && (
        <Lightbox items={visual} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
      )}
      <div className="review-foot">
        <a className="proof-link" href={explorerUrl(review.reviewID)} target="_blank" rel="noreferrer">
          View proof · {shortAddress(review.reviewID)}
        </a>
        {reportable && <ReportButton reviewID={review.reviewID} />}
      </div>
    </>
  );
}

/**
 * One review (with the same person's earlier, replaced reviews folded underneath).
 * - On a place's page it shows who wrote it (pseudonym or username, linking to their profile).
 * - `place`: lists across places (My reviews, profiles) show the place instead; `mine` labels the
 *   folded reviews as yours and has no Report button.
 */
export default function ReviewCard({ review, place, mine }) {
  const n = review.earlier?.length ?? 0;
  const earlierLabel = place
    ? mine
      ? n === 1 ? "Your earlier review of this place" : `Your ${n} earlier reviews of this place`
      : n === 1 ? "Earlier review of this place" : `${n} earlier reviews of this place`
    : n === 1 ? "Earlier review by the same person" : `${n} earlier reviews by the same person`;
  return (
    <article className="card review">
      {place && review.orgID && (
        <Link to={`/place/${review.orgID}`} style={{ fontWeight: 700, fontSize: 17, color: "var(--text)", textDecoration: "none" }}>
          {review.name || "A place"}
        </Link>
      )}
      {!place && review.author && (
        <Link to={`/u/${review.author}`} className="author">
          <Avatar address={review.author} size={30} />
          <span className="author-name">{displayName(review.author, review.authorName)}</span>
          {!review.authorName && <span className="author-kind">pseudonym</span>}
        </Link>
      )}
      <div className="review-head">
        <span className="score" aria-label={`${review.rating} out of 5`}>★ {review.rating}</span>
        <span className="muted">{formatDate(review.time)}</span>
        {review.current === false && <span className="muted">· earlier review, not counted</span>}
        <span className="proof-chip"><StarSealIcon />RECORDED ON-CHAIN</span>
      </div>
      <Body review={review} canReport={!mine} />
      {review.earlier?.length > 0 && (
        <details className="earlier">
          <summary>
            <strong style={{ color: "var(--text)" }}>
              {earlierLabel}
            </strong>{" "}
            · not counted in the rating
          </summary>
          {review.earlier.map((r) => (
            <div className="review" key={r.reviewID}>
              <div className="review-head">
                <span className="score">★ {r.rating}</span>
                <span className="muted">{formatDate(r.time)}</span>
              </div>
              <Body review={r} canReport={!mine} />
            </div>
          ))}
        </details>
      )}
    </article>
  );
}
