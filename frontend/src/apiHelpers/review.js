const API = process.env.REACT_APP_BACKEND_URL;

// Reads the backend's JSON error message, falling back to a generic one.
const errorMessage = async (response, fallback) => {
  try {
    const body = await response.json();
    return body?.message || fallback;
  } catch {
    return fallback;
  }
};

const fetchReviews = async (path) => {
  try {
    const response = await fetch(API + path, { method: "GET", credentials: "include" });
    if (!response.ok) {
      return { status: "error", message: await errorMessage(response, "Unable to fetch reviews") };
    }
    return { status: "success", reviews: await response.json() };
  } catch {
    return { status: "error", message: "Unable to reach the server" };
  }
};

export const fetchReviewsByUser = () => fetchReviews("review/byuser");
export const fetchReviewsByOrg = (orgID) => fetchReviews("review/byorg/" + encodeURIComponent(orgID));

// POSTs one file to a signed upload link, reporting bytes sent. Resolves with Pinata's response.
const uploadOne = (url, file, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(file.size);
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error(`Unable to upload ${file.name}. Please try again.`));
        }
      } else {
        reject(
          new Error(
            xhr.status === 400 || xhr.status === 415
              ? `${file.name}: the file's contents don't match a supported type`
              : `Unable to upload ${file.name}. Please try again.`
          )
        );
      }
    };
    xhr.onerror = () => reject(new Error(`Unable to upload ${file.name}. Check your connection and try again.`));
    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });

/**
 * Uploads files straight to IPFS storage. The backend hands out one short-lived upload link per
 * file; each file is POSTed to its link and comes back with a CID. Returns the CIDs in order.
 * `onProgress(fraction)` reports overall progress (0..1) across all files.
 */
export const uploadMedia = async (files, mimeOf = (f) => f.type, onProgress = () => {}) => {
  if (files.length === 0) return [];
  const response = await fetch(API + "review/uploads", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: files.map((f) => ({ mimeType: mimeOf(f), size: f.size })) }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Unable to prepare the upload"));
  const { uploads } = await response.json();

  const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
  const sent = files.map(() => 0);
  const report = () => onProgress(Math.min(1, sent.reduce((a, b) => a + b, 0) / total));

  return Promise.all(
    files.map(async (file, i) => {
      const { data } = await uploadOne(uploads[i].url, file, (bytes) => {
        sent[i] = bytes;
        report();
      });
      return data.cid;
    })
  );
};

/** A random key per submission, so a retried POST can't create the review twice. */
export const newIdempotencyKey = () =>
  window.crypto.randomUUID
    ? window.crypto.randomUUID().replaceAll("-", "")
    : Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Posts a review: { org, rating, text, images/videos/audios: [{ cid, caption }] }.
 * Returns { status: "success", reviewID } or { status: "error", message }.
 */
export const postReview = async (review, idempotencyKey) => {
  try {
    const response = await fetch(API + "review/add", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(review),
    });
    if (!response.ok) {
      return { status: "error", message: await errorMessage(response, "Unable to add the review") };
    }
    return await response.json();
  } catch {
    return { status: "error", message: "Unable to reach the server. Please try again." };
  }
};
