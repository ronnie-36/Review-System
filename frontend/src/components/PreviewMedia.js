import React, { useEffect, useState } from "react";
import { Input } from "reactstrap";

import removeImg from "./assets/remove.svg";

const iconByFn = {
  remove: { backgroundImage: `url(${removeImg})` },
};

function PreviewMedia({
  style,
  className,
  imageClassName,
  imageStyle,
  fileWithMeta: { remove },
  meta: {
    name = "",
    previewUrl,
    type,
    id,
    size = 0,
    status,
    duration,
    validationError,
  },
  canRemove,
  extra: { minSizeBytes },
  newReview,
  setNewReview,
}) {
  let title = `${name || "?"},`;
  if (duration) title = `${title},`;

  const [value, setValue] = useState("");

  // Which list (images/videos/audios) this attachment is in. Looked up by id rather than by MIME
  // type, because some files (e.g. .m4a on some systems) arrive with no type at all.
  const kind = ["images", "videos", "audios"].find((k) => newReview[k].some((m) => m.id === id));

  useEffect(() => {
    const caption = kind ? newReview[kind].find((m) => m.id === id)?.caption : undefined;
    setValue(caption ?? "");
  }, [newReview, id, kind]);

  function changeParentValue() {
    if (!kind) return;
    setNewReview((old) => ({
      ...old,
      [kind]: old[kind].map((m) => (m.id === id ? { ...m, caption: value } : m)),
    }));
  }

  if (status === "error_file_size" || status === "error_validation") {
    return (
      <div className={className} style={style}>
        <span className="dzu-previewFileNameError">{title}</span>
        {status === "error_file_size" && (
          <span>{size < minSizeBytes ? "File too small" : "File too big"}</span>
        )}
        {status === "error_validation" && (
          <span>{String(validationError)}</span>
        )}
        {canRemove && (
          <span
            className="dzu-previewButton"
            style={iconByFn.remove}
            onClick={remove}
          />
        )}
      </div>
    );
  }

  return (
    <div className={className} style={style}>
      <span
        style={{
          alignSelf: "flex-start",
          margin: "10px 3%",
          fontFamily: "Helvetica",
        }}
      >
        {previewUrl && (
          <img
            className={imageClassName}
            style={imageStyle}
            src={previewUrl}
            alt={title}
            title={title}
          />
        )}
      </span>
      {!previewUrl && <span className="dzu-previewFileName">{title}</span>}
      <Input
        onBlur={changeParentValue}
        type="text"
        placeholder="caption"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <div className="dzu-previewStatusContainer">
        {status !== "preparing" &&
          status !== "getting_upload_params" &&
          status !== "uploading" &&
          canRemove && (
            <span
              className="dzu-previewButton"
              style={iconByFn.remove}
              onClick={remove}
            />
          )}
      </div>
    </div>
  );
}

export default PreviewMedia;
