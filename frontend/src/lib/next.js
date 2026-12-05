// Where to go after signing in. Only same-site paths ("/place/…"), never "//evil.com" or URLs.
const KEY = "starstone:next";

export const safeNext = (value) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : null;

/** Google sign-in leaves the site, and the backend redirects back without `next`; keep it here. */
export const rememberNext = (value) => {
  const next = safeNext(value);
  if (next) sessionStorage.setItem(KEY, next);
  else sessionStorage.removeItem(KEY);
};

export const takeRememberedNext = () => {
  const next = safeNext(sessionStorage.getItem(KEY));
  sessionStorage.removeItem(KEY);
  return next;
};
