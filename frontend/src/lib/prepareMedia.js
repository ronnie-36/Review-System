// Prepares attachments in the browser before upload.
//
// Images are resized (longest edge 2048 px) and re-encoded. Besides making uploads much smaller,
// re-encoding drops the file's metadata: phone photos often embed EXIF data including the GPS
// location where they were taken, which would otherwise become public and permanent on IPFS.
// If an image can't be re-encoded we refuse it rather than upload the original.

const MAX_EDGE = 2048;
const QUALITY = 0.82;

async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try {
      // "from-image" applies the EXIF orientation, so portrait photos stay upright.
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // fall back to an <img> element below
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Returns a smaller, metadata-free copy of an image. GIFs are returned unchanged (resizing would
 * drop animation, and the format has no EXIF/GPS block). Throws if the image can't be processed.
 */
export async function compressImage(file, mimeType) {
  if (mimeType === "image/gif") return file;

  const bitmap = await loadBitmap(file);
  const width = bitmap.width;
  const height = bitmap.height;
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();

  // PNGs may be transparent: keep transparency with WebP where the browser can encode it
  // (otherwise the browser falls back to PNG). Everything else becomes JPEG.
  const wanted = mimeType === "image/png" ? "image/webp" : "image/jpeg";
  const blob = await toBlob(canvas, wanted, QUALITY);
  if (!blob) throw new Error(`${file.name}: couldn't process this image`);

  const ext = { "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" }[blob.type] || "img";
  const name = file.name.replace(/\.[^.]+$/, "") + "." + ext;
  return new File([blob], name, { type: blob.type, lastModified: Date.now() });
}

/** Duration of a video in seconds, or null if the browser can't read it. */
export function videoDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (value) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 10000);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      done(Number.isFinite(video.duration) ? video.duration : null);
    };
    video.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    video.src = url;
  });
}
