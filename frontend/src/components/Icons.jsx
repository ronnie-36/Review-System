// Small stroke icons (inline SVG, currentColor).
const base = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: "false" };

export const PlusIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} strokeWidth={2.4}><path d="M12 5v14M5 12h14" /></svg>
);
export const BackIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><path d="M15 18l-6-6 6-6" /></svg>
);
export const LocateIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
);
export const ShieldIcon = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} style={{ flex: "none", stroke: "var(--teal)" }}><path d="M12 3l7 3v6c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
);
export const InfoIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} style={{ flex: "none", marginTop: 2, stroke: "var(--teal)" }}><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>
);
export const CloseIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} strokeWidth={2.4}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const PersonIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} stroke="#5fd0c2" style={{ flex: "none", marginTop: 2 }}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
);
export const EyeOffIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} stroke="#5fd0c2" style={{ flex: "none", marginTop: 2 }}><path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z" /><path d="M4 4l16 16" /></svg>
);
export const LockIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} stroke="#5fd0c2" style={{ flex: "none", marginTop: 2 }}><path d="M12 3l7 3v6c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
);
export const StarSealIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5-4.9-4.6 6.6-.8z" fill="currentColor" /></svg>
);
export const FlagIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></svg>
);
export const HiddenIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base} style={{ flex: "none", marginTop: 1 }}><path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z" /><path d="M4 4l16 16" /></svg>
);
export const PasskeyIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" {...base}><circle cx="8" cy="8" r="4" /><path d="M2 21c.8-3.5 3.2-5.5 6-5.5 1.3 0 2.4.4 3.4 1.1" /><circle cx="17" cy="14" r="2.5" /><path d="M17 16.5V22M17 19.5h2" /></svg>
);
