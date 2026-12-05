import { RATING_WORDS } from "../lib/format.js";

const PATH = "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5-4.9-4.6 6.6-.8z";

/** Read-only stars for a rating (0..5, fractions shown as a partly faded star). */
export function Stars({ value = 0, size = 20, color = "var(--teal)", empty = "var(--star-empty)" }) {
  return (
    <span className="stars" role="img" aria-label={`${value ? value.toFixed(1) : "No"} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = value >= i ? 1 : value > i - 1 ? 0.45 : 0;
        return (
          <svg key={i} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
            <path d={PATH} style={{ fill: fill ? color : empty }} opacity={fill && fill < 1 ? fill : 1} />
          </svg>
        );
      })}
    </span>
  );
}

/** Star picker: real buttons (keyboard and screen-reader friendly) with the rating's word. */
export function StarInput({ value, onChange, disabled }) {
  return (
    <div className="star-input" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={`${i} ${i === 1 ? "star" : "stars"}: ${RATING_WORDS[i]}`}
          disabled={disabled}
          onClick={() => onChange(i)}
        >
          <svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true">
            <path d={PATH} style={{ fill: value >= i ? "var(--teal)" : "none", stroke: value >= i ? "var(--teal)" : "var(--star-outline)" }} strokeWidth="1.6" />
          </svg>
        </button>
      ))}
      <span style={{ marginLeft: 10, fontWeight: 600 }} aria-live="polite">
        {value ? `${value} · ${RATING_WORDS[value]}` : "Choose a rating"}
      </span>
    </div>
  );
}
