import { useState } from "react";
import { Link } from "react-router-dom";
import { explorerUrl, formatDate, shortAddress } from "../lib/format.js";
import useFallbackUrl from "../lib/useFallbackUrl.js";
import { StarSealIcon } from "./Icons.jsx";
import Lightbox from "./Lightbox.jsx";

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

function Video({ item }) {
  const [src, onError] = useFallbackUrl(item);
  return (
    <figure>
      <video controls preload="metadata" key={src}>
        <source src={src} onError={onError} />
      </video>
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
  const [viewing, setViewing] = useState(null); // index of the photo open in the lightbox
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
          {review.videos.map((m) => <Video key={m.cid} item={m} />)}
          {review.audios.map((m) => <Audio key={m.cid} item={m} />)}
        </div>
      )}
      {viewing !== null && (
        <Lightbox items={review.images} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
      )}
      <a className="proof-link" href={explorerUrl(review.reviewID)} target="_blank" rel="noreferrer">
        View proof · {shortAddress(review.reviewID)}
      </a>
    </>
  );
}

/**
 * One review (with the same person's earlier, replaced reviews folded underneath). `place` shows
 * which organisation it's about and labels the folded reviews as yours (My reviews).
 */
export default function ReviewCard({ review, place }) {
  const n = review.earlier?.length ?? 0;
  const earlierLabel = place
    ? n === 1 ? "Your earlier review of this place" : `Your ${n} earlier reviews of this place`
    : n === 1 ? "Earlier review by the same person" : `${n} earlier reviews by the same person`;
  return (
    <article className="card review">
      {place && review.orgID && (
        <Link to={`/place/${review.orgID}`} style={{ fontWeight: 700, fontSize: 17, color: "var(--text)", textDecoration: "none" }}>
          {review.name || "A place"}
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
