// The only reasons a review can be hidden. Mirrors REPORT_REASONS in backend/lib/validation.js
// (src/test/media.test.js checks they match).
export const REPORT_REASONS = {
  personal: "Shares someone's personal details",
  sexual: "Sexual content",
  hate: "Hate, harassment or threats",
  illegal: "Illegal content",
  spam: "Spam or not about this place",
};
export const REPORT_NOTE_MAX = 300;

// Shown wherever reporting or hiding is explained.
export const NEVER = [
  "Reviews are never edited or deleted. They stay recorded on-chain.",
  "A hidden review's rating still counts.",
  "Reviews are never hidden for being negative, or because a place disagrees.",
  "Places can't pay to hide reviews.",
];
