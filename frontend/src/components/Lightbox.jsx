import { useEffect, useRef, useState } from "react";
import useFallbackUrl from "../lib/useFallbackUrl.js";
import { BackIcon, CloseIcon } from "./Icons.jsx";

/**
 * Full-size viewer for a review's photos and videos (a modal <dialog>: Esc closes it, focus stays
 * inside). `items` = [{ kind: "image" | "video", cid, url, urls, caption }]. The caption sits right
 * under the media; arrow keys and buttons move between items.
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
      if (e.target instanceof HTMLVideoElement) return; // arrows seek inside a focused video
      if (e.key === "ArrowRight" && index < items.length - 1) onIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, items.length, onIndex]);

  const label = item.kind === "video" ? "Video" : "Photo";
  const closeOnBackdrop = (e) => e.target === e.currentTarget && onClose();
  return (
    <dialog ref={ref} className="lightbox" aria-label={`${label} viewer`} onClose={onClose} onCancel={onClose} onClick={closeOnBackdrop}>
      <div className="lightbox-stage" onClick={closeOnBackdrop}>
        <figure className="lightbox-figure">
          <div className="lightbox-media">
            {!loaded && <span className="spinner lightbox-spinner" role="status" aria-label={`Loading ${label.toLowerCase()}`} />}
            {item.kind === "video" ? (
              <video key={src} src={src} controls autoPlay playsInline onError={onError} onLoadedData={() => setLoaded(true)} />
            ) : (
              <img
                key={src}
                src={src}
                onError={onError}
                onLoad={() => setLoaded(true)}
                alt={item.caption || `${label} ${index + 1} of ${items.length}`}
                style={{ opacity: loaded ? 1 : 0 }}
              />
            )}
          </div>
          {(item.caption || items.length > 1) && (
            <figcaption className="lightbox-caption">
              {item.caption && <span>{item.caption}</span>}
              {items.length > 1 && <span className="lightbox-count">{index + 1} of {items.length}</span>}
            </figcaption>
          )}
        </figure>
      </div>
      <button type="button" className="lightbox-btn lightbox-close" aria-label="Close" onClick={onClose} autoFocus>
        <CloseIcon size={20} />
      </button>
      {index > 0 && (
        <button type="button" className="lightbox-btn lightbox-prev" aria-label={`Previous`} onClick={() => onIndex(index - 1)}>
          <BackIcon size={22} />
        </button>
      )}
      {index < items.length - 1 && (
        <button type="button" className="lightbox-btn lightbox-next" aria-label={`Next`} onClick={() => onIndex(index + 1)}>
          <span style={{ display: "inline-flex", transform: "scaleX(-1)" }}><BackIcon size={22} /></span>
        </button>
      )}
    </dialog>
  );
}
