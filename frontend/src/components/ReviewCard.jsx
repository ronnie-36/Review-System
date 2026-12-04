import { Link } from "react-router-dom";
import { explorerUrl, formatDate, shortAddress } from "../lib/format.js";
import useFallbackUrl from "../lib/useFallbackUrl.js";
import { StarSealIcon } from "./Icons.jsx";

function Photo({ item }) {
  const [src, onError] = useFallbackUrl(item);
  return (
    <figure>
      <a href={src} target="_blank" rel="noreferrer" className="media-button" aria-label={item.caption ? `Open photo: ${item.caption}` : "Open photo"}>
        <img src={src} onError={onError} alt={item.caption || "Photo from the review"} loading="lazy" />
      </a>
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
          {review.images.map((m) => <Photo key={m.cid} item={m} />)}
          {review.videos.map((m) => <Video key={m.cid} item={m} />)}
          {review.audios.map((m) => <Audio key={m.cid} item={m} />)}
        </div>
      )}
      <a className="proof-link" href={explorerUrl(review.reviewID)} target="_blank" rel="noreferrer">
        View proof · {shortAddress(review.reviewID)}
      </a>
    </>
  );
}

/**
 * One review (with the same person's earlier, replaced reviews folded underneath). `place` shows
 * which organisation it's about (My reviews).
 */
export default function ReviewCard({ review, place }) {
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
              {review.earlier.length === 1 ? "Earlier review by the same person" : `${review.earlier.length} earlier reviews by the same person`}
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
