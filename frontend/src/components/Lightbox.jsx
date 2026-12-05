import { useEffect, useRef, useState } from "react";
import useFallbackUrl from "../lib/useFallbackUrl.js";
import { BackIcon, CloseIcon } from "./Icons.jsx";

/**
 * Full-size photo viewer over the page (a modal <dialog>: Esc closes it, focus stays inside).
 * Arrow keys and buttons move between the review's photos.
 */
export default function Lightbox({ items, index, onIndex, onClose }) {
  const ref = useRef(null);
  const item = items[index];
  const [src, onError] = useFallbackUrl(item);
  const [loaded, setLoaded] = useState(false);

  // Open as a modal. No close() on cleanup: removing the element closes it, and calling close()
  // would fire onClose (React's development double-run of effects would shut it at once).
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
  }, []);

  useEffect(() => setLoaded(false), [src]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "ArrowRight" && index < items.length - 1) onIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, items.length, onIndex]);

  return (
    <dialog
      ref={ref}
      className="lightbox"
      aria-label="Photo viewer"
      onClose={onClose}
      onCancel={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="lightbox-frame" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {!loaded && <span className="spinner lightbox-spinner" role="status" aria-label="Loading photo" />}
        <img
          key={item.cid}
          src={src}
          onError={onError}
          onLoad={() => setLoaded(true)}
          alt={item.caption || `Photo ${index + 1} of ${items.length}`}
          style={{ opacity: loaded ? 1 : 0 }}
        />
      </div>
      <div className="lightbox-bar">
        <span className="lightbox-caption">{item.caption || ""}</span>
        {items.length > 1 && <span className="lightbox-count">{index + 1} / {items.length}</span>}
      </div>
      <button type="button" className="lightbox-btn lightbox-close" aria-label="Close" onClick={onClose} autoFocus>
        <CloseIcon size={20} />
      </button>
      {index > 0 && (
        <button type="button" className="lightbox-btn lightbox-prev" aria-label="Previous photo" onClick={() => onIndex(index - 1)}>
          <BackIcon size={22} />
        </button>
      )}
      {index < items.length - 1 && (
        <button type="button" className="lightbox-btn lightbox-next" aria-label="Next photo" onClick={() => onIndex(index + 1)}>
          <span style={{ display: "inline-flex", transform: "scaleX(-1)" }}><BackIcon size={22} /></span>
        </button>
      )}
    </dialog>
  );
}
