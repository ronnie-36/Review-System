// Backend API. All requests send the httpOnly session cookie (credentials: "include").
const BASE = (import.meta.env.VITE_BACKEND_URL || "/api/").replace(/\/?$/, "/");

export const backendUrl = (path) => BASE + path;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** JSON request. Throws ApiError with the backend's user-facing message on failure. */
export async function api(path, { method = "GET", body, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json", ...headers } : headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach Starstone right now. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data?.message || (typeof data === "string" ? data : null) || "Something went wrong. Please try again.";
    throw new ApiError(message, res.status);
  }
  return data;
}

const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null);
  return entries.length ? "?" + new URLSearchParams(entries).toString() : "";
};

// --- Auth ---------------------------------------------------------------------------------
export const auth = {
  /** The signed-in user's profile, or null. */
  async check() {
    try {
      return await api("auth/check");
    } catch (err) {
      if (err.status === 401) return null;
      throw err;
    }
  },
  sendCode: (phone) => api("auth/phone", { method: "POST", body: { phone } }),
  verifyCode: (phone, otp, remember) => api("auth/phone/verifyOTP", { method: "POST", body: { phone, otp, remember } }),
  logout: () => api("auth/logout", { method: "POST", body: {} }),
  /** Ends every session of this account, on every device (this one too). */
  logoutAll: () => api("auth/logout-all", { method: "POST", body: {} }),
  passkeys: () => api("auth/passkey"),
  passkeyRegisterOptions: () => api("auth/passkey/register/options", { method: "POST", body: {} }),
  passkeyRegister: (response) => api("auth/passkey/register/verify", { method: "POST", body: { response } }),
  passkeyRemove: (id) => api("auth/passkey/remove", { method: "POST", body: { id } }),
  passkeyLoginOptions: () => api("auth/passkey/login/options", { method: "POST", body: {} }),
  passkeyLogin: (response, remember) => api("auth/passkey/login/verify", { method: "POST", body: { response, remember } }),
  googleUrl: (remember) => backendUrl(remember ? "auth/google?remember=1" : "auth/google"),
};

// --- Places -------------------------------------------------------------------------------
export const orgs = {
  byId: (id) => api(`org/${encodeURIComponent(id)}`),
  /**
   * The org for a Google place ID. Places nobody has looked up yet are only created for signed-in
   * users with a verified phone; otherwise this resolves to null.
   */
  async byPlaceId(placeId) {
    try {
      return await api("org/search", { method: "POST", body: { place_id: placeId } });
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  },
  nearby: (lat, lng, radiusKm) => api(`org/nearby${qs({ lat, lng, radiusKm })}`),
};

// --- Reviews ------------------------------------------------------------------------------
export const reviews = {
  /** One page, newest first: { reviews, nextBefore }. */
  byOrg: (orgId, { before, offset, rating, sort, limit = 10 } = {}) =>
    api(`review/byorg/${encodeURIComponent(orgId)}${qs({ before, offset, rating, sort: sort === "newest" ? undefined : sort, limit })}`),
  /** { counts: {1..5}, total }: a place's current reviews by star rating. */
  breakdown: (orgId) => api(`review/breakdown/${encodeURIComponent(orgId)}`),
  mine: ({ before, limit = 10 } = {}) => api(`review/byuser${qs({ before, limit })}`),
  /** Content check of the text before anything is uploaded; throws with what to change. */
  check: (text, captions) => api("review/check", { method: "POST", body: { text, captions } }),
  /** { canReview, nextAllowedAt, current } for the signed-in user. */
  eligibility: (orgId) => api(`review/eligibility/${encodeURIComponent(orgId)}`),
  /** Reports a review that breaks the rules (reason: a key of REPORT_REASONS). */
  report: (review, reason, note) => api("review/report", { method: "POST", body: { review, reason, note } }),
  post: (review, idempotencyKey) =>
    api("review/add", { method: "POST", body: review, headers: { "Idempotency-Key": idempotencyKey } }),
};

// --- Public profiles ----------------------------------------------------------------------
export const profiles = {
  /** { address, username } of the signed-in user. */
  me: () => api("profile/me"),
  /** Sets the username, or removes it with null. */
  setUsername: (username) => api("profile/username", { method: "PUT", body: { username } }),
  /** { address, username, reviewCount, reviews, nextBefore } for an author address. */
  get: (address, { before, limit = 10 } = {}) => api(`profile/${encodeURIComponent(address)}${qs({ before, limit })}`),
};

// --- Moderation ---------------------------------------------------------------------------
export const moderation = {
  /** The public log, newest first: { entries, nextBefore, totals }; `review` limits it to one review. */
  log: ({ before, limit = 20, review } = {}) => api(`moderation/log${qs({ before, limit, review })}`),
};

// --- Admin (moderation) -------------------------------------------------------------------
export const admin = {
  /** { reports, hidden, decided }: how many reviews are in each tab. */
  counts: () => api("admin/counts"),
  /** { total, reviews, places } for a tab with filters: { tab, q, reason, action, org, sort, offset }. */
  cases: (filters) => api(`admin/cases${qs(Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== "")))}`),
  /** One review's content, status, reports and decisions. */
  review: (address) => api(`admin/review/${encodeURIComponent(address)}`),
  /** action: hide | keep | restore | remove. Returns { reportsClosed, removal, review }. */
  decide: (body) => api("admin/decide", { method: "POST", body }),
};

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
          reject(new Error(`Couldn't upload ${file.name}. Please try again.`));
        }
      } else {
        reject(
          new Error(
            xhr.status === 400 || xhr.status === 415
              ? `${file.name}: the file's contents don't match a supported type`
              : `Couldn't upload ${file.name}. Please try again.`
          )
        );
      }
    };
    xhr.onerror = () => reject(new Error(`Couldn't upload ${file.name}. Check your connection and try again.`));
    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });

/**
 * Uploads files straight to IPFS storage: the backend hands out one short-lived link per file,
 * each file is POSTed to its link and comes back with a CID. Returns the CIDs in order.
 * `onProgress(fraction)` reports overall progress (0..1).
 */
export async function uploadMedia(files, mimeOf, onProgress = () => {}) {
  if (files.length === 0) return [];
  const { uploads } = await api("review/uploads", {
    method: "POST",
    body: { files: files.map((f) => ({ mimeType: mimeOf(f), size: f.size })) },
  });
  const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
  const sent = files.map(() => 0);
  return Promise.all(
    files.map(async (file, i) => {
      const { data } = await uploadOne(uploads[i].url, file, (bytes) => {
        sent[i] = bytes;
        onProgress(Math.min(1, sent.reduce((a, b) => a + b, 0) / total));
      });
      return data.cid;
    })
  );
}

/** A random key per submission, so a retried post can't create the review twice. */
export const newIdempotencyKey = () =>
  window.crypto.randomUUID
    ? window.crypto.randomUUID().replaceAll("-", "")
    : Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
