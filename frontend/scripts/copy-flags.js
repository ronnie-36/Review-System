// Copies the phone-number flag SVGs into public/flags, so they load from our own origin
// instead of a third-party CDN (they were slow) and stay out of the JS bundle.
import { cpSync } from "node:fs";
cpSync("node_modules/country-flag-icons/3x2", "public/flags", { recursive: true, filter: (p) => !p.includes(".") || p.endsWith(".svg") });
