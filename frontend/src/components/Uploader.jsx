import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { ACCEPT, CAPTION_MAX, MEDIA, PER_KIND, kindOf } from "../lib/media.js";
import { videoDuration } from "../lib/prepareMedia.js";
import { CloseIcon, PlusIcon } from "./Icons.jsx";

let nextId = 1;

/**
 * Attachment tiles: preview, caption, remove; plus a tile to add files (click or drop).
 * `items` = [{ id, file, kind, caption, url }]; `onChange(updater)` like setState.
 */
export default function Uploader({ items, onChange, disabled }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const urls = useRef(new Set());

  // Free preview URLs when the form goes away.
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  async function add(fileList) {
    const files = Array.from(fileList ?? []);
    const counts = Object.fromEntries(Object.keys(MEDIA).map((k) => [k, items.filter((i) => i.kind === k).length]));
    const accepted = [];
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind) {
        toast.error(`${file.name}: that file type isn't supported`);
        continue;
      }
      const rules = MEDIA[kind];
      const limitMB = rules.maxOriginalMB || rules.maxMB;
      if (file.size > limitMB * 1024 * 1024) {
        toast.error(`${file.name} is larger than ${limitMB} MB`);
        continue;
      }
      if (counts[kind] >= PER_KIND) {
        toast.error(`You can attach up to ${PER_KIND} ${kind}`);
        continue;
      }
      if (rules.maxSeconds) {
        const seconds = await videoDuration(file);
        if (seconds !== null && seconds > rules.maxSeconds + 0.5) {
          toast.error(`${file.name} is ${Math.round(seconds)} s long; videos can be at most ${rules.maxSeconds} s`);
          continue;
        }
      }
      counts[kind] += 1;
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      accepted.push({ id: nextId++, file, kind, caption: "", url });
    }
    if (accepted.length) onChange((old) => [...old, ...accepted]);
  }

  function remove(id) {
    onChange((old) => {
      const gone = old.find((i) => i.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return old.filter((i) => i.id !== id);
    });
  }

  const setCaption = (id, caption) => onChange((old) => old.map((i) => (i.id === id ? { ...i, caption } : i)));

  return (
    <div className="tiles">
      {items.map((item) => (
        <div className="tile" key={item.id}>
          <div className="thumb">
            {item.kind === "images" && <img src={item.url} alt="" />}
            {item.kind === "videos" && <video src={item.url} muted preload="metadata" />}
            {item.kind === "audios" && <span>Audio · {item.file.name}</span>}
          </div>
          <span className="tiny muted" style={{ overflowWrap: "anywhere" }}>{item.file.name}</span>
          <input
            className="input"
            aria-label={`Caption for ${item.file.name}`}
            placeholder="Add a caption"
            maxLength={CAPTION_MAX}
            value={item.caption}
            disabled={disabled}
            onChange={(e) => setCaption(item.id, e.target.value)}
          />
          <button type="button" className="remove" aria-label={`Remove ${item.file.name}`} disabled={disabled} onClick={() => remove(item.id)}>
            <CloseIcon />
          </button>
        </div>
      ))}
      <button
        type="button"
        className={`tile-add${dragging ? " is-dragging" : ""}`}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) add(e.dataTransfer.files);
        }}
      >
        <PlusIcon size={24} />
        Add files
        <span className="tiny muted" style={{ fontWeight: 400 }}>or drop them here</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
