import { useEffect, useState } from "react";

const PHONE = "(max-width: 900px)";
const isPhone = () => window.matchMedia?.(PHONE).matches ?? false;

/**
 * A side-column box. On desktop it's open beside the main list. On phones the side column moves
 * above the list (see .content-wide > .side), so each box starts folded to one line that opens
 * on tap: reachable at once, without pushing the list down.
 */
export default function InfoPanel({ title, hint, className = "card-soft", children }) {
  const [open, setOpen] = useState(() => !isPhone());
  useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const onChange = (e) => setOpen(!e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return (
    <details className={`info-panel ${className}`} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <h2>{title}</h2>
        {hint && !open && <span className="info-panel-hint">{hint}</span>}
      </summary>
      <div className="info-panel-body">{children}</div>
    </details>
  );
}
