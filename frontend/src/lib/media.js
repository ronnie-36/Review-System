// Media and review limits. Must match backend/lib/validation.js (a test checks they do).
export const TEXT_MAX = 1000;
export const CAPTION_MAX = 200;
export const PER_KIND = 5;

// Accepted MIME spellings per kind (browsers and Pinata name some formats differently).
// Images are compressed before upload, so larger originals are fine; the result must fit maxMB.
export const MEDIA = {
  images: {
    label: "photo",
    types: ["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp", "image/gif"],
    maxMB: 10,
    maxOriginalMB: 25,
  },
  videos: { label: "video", types: ["video/mp4", "video/webm", "video/quicktime"], maxMB: 30, maxSeconds: 60 },
  audios: {
    label: "audio clip",
    types: [
      "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac",
      "audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave",
    ],
    maxMB: 10,
  },
};

// Some systems report no type for e.g. .m4a; fall back to the extension.
const BY_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/x-m4a", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav",
};

export const mimeOf = (file) =>
  (file.type || BY_EXTENSION[file.name.split(".").pop().toLowerCase()] || "").split(";")[0].trim().toLowerCase();

export const kindOf = (file) => Object.keys(MEDIA).find((k) => MEDIA[k].types.includes(mimeOf(file))) ?? null;

export const ACCEPT = [
  ...Object.values(MEDIA).flatMap((m) => m.types),
  ...Object.keys(BY_EXTENSION).map((ext) => "." + ext),
].join(",");
