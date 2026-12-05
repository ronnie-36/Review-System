import { StarSealIcon } from "./Icons.jsx";

/**
 * How a place's rating is made up: one bar per star rating. Each row is a button that filters the
 * reviews to that rating (pressed again, it clears the filter).
 */
export default function RatingBreakdown({ breakdown, active, onPick }) {
  const max = Math.max(1, ...Object.values(breakdown.counts));
  return (
    <div className="breakdown" role="group" aria-label="Filter reviews by rating">
      {[5, 4, 3, 2, 1].map((star) => {
        const count = breakdown.counts[star] ?? 0;
        const pressed = active === star;
        return (
          <button
            key={star}
            type="button"
            className={`breakdown-row${pressed ? " is-active" : ""}`}
            aria-pressed={pressed}
            disabled={count === 0 && !pressed}
            onClick={() => onPick(pressed ? null : star)}
            title={count === 0 ? `No ${star}-star reviews` : pressed ? "Show all reviews" : `Show ${star}-star reviews`}
          >
            <span className="breakdown-star">{star}<StarSealIcon size={11} /></span>
            <span className="breakdown-bar" aria-hidden="true"><span style={{ width: `${(count / max) * 100}%` }} /></span>
            <span className="breakdown-count">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
