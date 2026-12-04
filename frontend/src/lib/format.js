const CLUSTER = import.meta.env.VITE_SOLANA_CLUSTER || "devnet";

/** "3 Dec 2026" */
export const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** 3.4, or null when there is no rating yet. */
export const formatRating = (value) => (value == null ? null : (Math.round(value * 10) / 10).toFixed(1));

/** "Kxtz…8mEL" */
export const shortAddress = (address) => (address ? `${address.slice(0, 4)}…${address.slice(-4)}` : "");

/** Solana Explorer page for an on-chain account (a review's proof). */
export const explorerUrl = (address) =>
  `https://explorer.solana.com/address/${address}${CLUSTER === "mainnet-beta" ? "" : `?cluster=${CLUSTER}`}`;

export const RATING_WORDS = ["", "Terrible", "Poor", "Okay", "Good", "Excellent"];

/** "128 reviews" / "1 review" / "No reviews yet" */
export const reviewCountLabel = (count) =>
  !count ? "No reviews yet" : `${count} ${count === 1 ? "review" : "reviews"}`;

/** "+91 ••••• •3210": enough to recognise your own number, not to read it off a screen. */
export const maskPhone = (phone) => {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  return `${phone.startsWith("+") ? "+" : ""}${digits.slice(0, 2)} ••••• •${digits.slice(-4)}`;
};
