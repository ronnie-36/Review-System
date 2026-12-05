// The Chiseled mark: a faceted star carved into a stone tile. Under 32 px the facets turn to mush,
// so small sizes use a flat star (the favicon does the same).
const FACETS = [
  ["M50 53 L50 19 L58.2 41.7 Z", true],
  ["M50 53 L58.2 41.7 L82.3 42.5 Z", false],
  ["M50 53 L82.3 42.5 L63.3 57.3 Z", true],
  ["M50 53 L63.3 57.3 L70 80.5 Z", false],
  ["M50 53 L70 80.5 L50 67 Z", true],
  ["M50 53 L50 67 L30 80.5 Z", false],
  ["M50 53 L30 80.5 L36.7 57.3 Z", true],
  ["M50 53 L36.7 57.3 L17.7 42.5 Z", false],
  ["M50 53 L17.7 42.5 L41.8 41.7 Z", true],
  ["M50 53 L41.8 41.7 L50 19 Z", false],
];
const STAR = "M50 19 L58.2 41.7 L82.3 42.5 L63.3 57.3 L70 80.5 L50 67 L30 80.5 L36.7 57.3 L17.7 42.5 L41.8 41.7 Z";

export function LogoMark({ size = 28, onDark = false }) {
  // On light pages the tile follows the theme (it would vanish into a dark page otherwise).
  const tile = onDark ? "#24363e" : "var(--logo-tile)";
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="92" height="92" rx="22" style={{ fill: tile }} />
      {size < 32 ? (
        <path d={STAR} fill="#5fd0c2" />
      ) : (
        FACETS.map(([d, light]) => <path key={d} d={d} fill={light ? "#8fe3d8" : "#1f9c90"} />)
      )}
    </svg>
  );
}
