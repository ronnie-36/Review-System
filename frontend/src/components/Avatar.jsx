import { avatarSpec } from "../lib/identity.js";

/** A generated avatar for an author address (no photos: nothing personal, nothing to moderate). */
export default function Avatar({ address, size = 32 }) {
  const { bg, fg, cells } = avatarSpec(address);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false" style={{ flex: "none", display: "block" }}>
      <rect width="100" height="100" rx="24" fill={bg} />
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={20 + x * 12} y={20 + y * 12} width="12" height="12" fill={fg} />
      ))}
    </svg>
  );
}
