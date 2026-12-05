import { useState } from "react";
import { Link } from "react-router-dom";
import { explorerUrl, formatDate, shortAddress } from "../lib/format.js";
import useFallbackUrl from "../lib/useFallbackUrl.js";
import { StarSealIcon } from "./Icons.jsx";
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

function Body({ review }) {
  const media = review.images.length + review.videos.length + review.audios.length;
  const [viewing, setViewing] = useState(null); // index into `visual` open in the viewer
  const visual = [
    ...review.images.map((m) => ({ ...m, kind: "image" })),
    ...review.videos.map((m) => ({ ...m, kind: "video" })),
  ];
  return (
    <>
      {review.contentUnavailable ? (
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
      <a className="proof-link" href={explorerUrl(review.reviewID)} target="_blank" rel="noreferrer">
        View proof · {shortAddress(review.reviewID)}
      </a>
    </>
  );
}

/**
 * One review (with the same person's earlier, replaced reviews folded underneath).
 * - On a place's page it shows who wrote it (pseudonym or username, linking to their profile).
 * - `place`: lists across places (My reviews, profiles) show the place instead; `mine` labels the
 *   folded reviews as yours.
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
      <Body review={review} />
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
              <Body review={r} />
            </div>
          ))}
        </details>
      )}
    </article>
  );
}
