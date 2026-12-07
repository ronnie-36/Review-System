// Central, validated configuration. Import `config` instead of reading process.env directly.
import dotenv from "dotenv";
import { z } from "zod";

// Tests must not pick up a developer's real credentials from backend/.env.
// In production the values come from a file mounted from Secret Manager (ENV_FILE); variables
// already set by the platform (e.g. Cloud Run's PORT) take precedence over the file.
if (process.env.NODE_ENV !== "test") dotenv.config({ quiet: true, path: process.env.ENV_FILE || undefined });

const csv = (value) =>
  (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  // Number of reverse proxies in front of the app (Cloud Run = 1). Needed for correct client IPs in rate limiting.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_NAME: z.string().min(1),
  DB_USERNAME: z.string().min(1),
  DB_PASSWORD: z.string().default(""),
  DB_SSL: z.enum(["true", "false"]).default("false"),
  // Local Docker MySQL only: lets mysql2 fetch the server's RSA key for caching_sha2_password
  // logins over a non-TLS connection. Refused in production (use DB_SSL=true there).
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.enum(["true", "false"]).default("false"),

  // Public URL of this API (used for the Google OAuth callback) and of the frontend (CORS + redirects).
  DOMAIN_LINK: z.url(),
  FRONTEND_LINK: z.url(),
  // Shared secret the site's /api proxy (frontend/functions/api) sends as X-Starstone-Proxy. When
  // set, requests without it get 404, so the API can only be reached through the site (and the
  // client IP the proxy forwards can be trusted). Required in production.
  PROXY_SECRET: z.string().min(32, "PROXY_SECRET must be at least 32 characters").optional(),
  // Optional cookie Domain attribute, e.g. "starstone.rahul.kr" to share the cookie with api.starstone.rahul.kr.
  COOKIE_DOMAIN: z.string().optional(),

  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN_DAYS: z.coerce.number().int().positive().default(7),
  // Sessions with "Remember me" ticked (a fixed lifetime; sessions are never extended).
  REMEMBER_ME_DAYS: z.coerce.number().int().positive().default(30),
  // Secret used to derive the pseudonymous IDs written on-chain (see services/chainId.js).
  CHAIN_ID_SECRET: z.string().min(32, "CHAIN_ID_SECRET must be at least 32 characters"),

  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_API_KEY: z.string().min(1),

  TWILIO_ACCOUNT_SID: z.string().min(1),
  TWILIO_AUTH_TOKEN: z.string().min(1),
  TWILIO_VERIFY_SERVICE: z.string().min(1),
  TWILIO_CHANNEL: z.enum(["sms", "whatsapp", "call"]).default("sms"),
  // Comma-separated E.164 prefixes allowed to receive OTPs, e.g. "+91". Empty = any country.
  OTP_ALLOWED_PREFIXES: z.string().optional(),
  // Comma-separated E.164 phone numbers of the people who can use the admin page (moderation).
  // Empty = nobody. Their phones are verified by OTP like everyone else's.
  ADMIN_PHONES: z.string().optional(),

  // IPFS storage: Pinata (primary; also issues browser upload links) + Filebase (replica).
  PINATA_JWT: z.string().min(100, "PINATA_JWT looks truncated"),
  // Dedicated gateway domain, e.g. "example-123.mypinata.cloud" (no scheme, no path).
  PINATA_GATEWAY: z.string().regex(/^[a-z0-9.-]+$/i, "PINATA_GATEWAY must be a bare domain"),
  FILEBASE_KEY: z.string().min(1),
  FILEBASE_SECRET: z.string().min(1),
  FILEBASE_BUCKET: z.string().min(3),
  // Media backup: "filebase-pin" asks Filebase to pin each media CID (IPFS Pinning Service API,
  // paid Filebase plans only). "off" keeps media on Pinata only. Review documents are always
  // stored with both providers.
  MEDIA_BACKUP: z.enum(["off", "filebase-pin"]).default("off"),
  // The scheduled job warns (and Cloud Monitoring emails) when the server wallet drops below this.
  WALLET_LOW_SOL: z.coerce.number().positive().default(2),
  FILEBASE_PINNING_API: z.url().default("https://api.filebase.io/v1/ipfs"),
  // Extra read gateways tried after Pinata's and Filebase's, comma-separated, each ending in /ipfs/.
  // Every document fetched is checked against its CID, so untrusted gateways are safe here.
  IPFS_EXTRA_GATEWAYS: z.string().optional(),

  // Content checks before a review is recorded (see services/moderationService.js). Personal
  // details (phone numbers, emails, ID numbers) are always refused, locally and for free.
  // "google": Cloud Natural Language moderateText (text), Cloud Vision SafeSearch (photos, and
  // a few random frames of each video, extracted with ffmpeg). Each needs its API enabled on the key.
  MODERATION_TEXT: z.enum(["off", "google"]).default("off"),
  MODERATION_IMAGES: z.enum(["off", "google"]).default("off"),
  MODERATION_VIDEOS: z.enum(["off", "google"]).default("off"),
  // Defaults to GOOGLE_API_KEY. The key needs Cloud Natural Language API / Cloud Vision API.
  GOOGLE_MODERATION_API_KEY: z.string().min(1).optional(),
  FFMPEG_PATH: z.string().default("ffmpeg"),
  FFPROBE_PATH: z.string().default("ffprobe"),

  // Shared rate-limit counters, idempotency keys and caches. Required in production; without it
  // (local dev, tests) everything falls back to per-process memory.
  REDIS_URL: z.string().regex(/^rediss?:\/\//, "REDIS_URL must start with redis:// or rediss://").optional(),

  ANCHOR_PROVIDER_URL: z.url(),
  // Comma-separated RPC URLs tried, in order, when ANCHOR_PROVIDER_URL fails or is rate-limited.
  SOLANA_FALLBACK_RPC_URLS: z.string().optional(),
  ANCHOR_WALLET: z.string().min(1),
})
  .refine((env) => env.NODE_ENV !== "production" || env.REDIS_URL, {
    path: ["REDIS_URL"],
    message: "REDIS_URL is required in production",
  })
  .refine((env) => env.NODE_ENV !== "production" || env.PROXY_SECRET, {
    path: ["PROXY_SECRET"],
    message: "PROXY_SECRET is required in production",
  })
  .refine((env) => env.NODE_ENV !== "production" || env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL !== "true", {
    path: ["DB_ALLOW_PUBLIC_KEY_RETRIEVAL"],
    message: "not allowed in production; connect with DB_SSL=true",
  });

function load() {
  // Tests run without real credentials; give them harmless placeholders.
  const source =
    process.env.NODE_ENV === "test" ? { ...testDefaults, ...process.env } : process.env;
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    // Fail fast with a readable message instead of crashing later on first use.
    console.error(`Invalid or missing environment variables:\n${problems}`);
    process.exit(1);
  }
  const env = parsed.data;
  return {
    ...env,
    isProduction: env.NODE_ENV === "production",
    otpAllowedPrefixes: csv(env.OTP_ALLOWED_PREFIXES),
    adminPhones: csv(env.ADMIN_PHONES),
    solanaFallbackRpcs: csv(env.SOLANA_FALLBACK_RPC_URLS),
    // Read order: our Pinata gateway, Filebase's gateway, then any extras.
    ipfsGateways: [
      `https://${env.PINATA_GATEWAY}/ipfs/`,
      "https://ipfs.filebase.io/ipfs/",
      ...csv(env.IPFS_EXTRA_GATEWAYS),
    ],
  };
}

const testDefaults = {
  DB_HOST: "localhost",
  DB_NAME: "starstone_test",
  DB_USERNAME: "test",
  DOMAIN_LINK: "http://localhost:5000",
  FRONTEND_LINK: "http://localhost:3000",
  JWT_SECRET: "test-jwt-secret-test-jwt-secret-0000",
  CHAIN_ID_SECRET: "test-chain-id-secret-test-chain-id-00",
  GOOGLE_CLIENT_ID: "test",
  GOOGLE_CLIENT_SECRET: "test",
  GOOGLE_API_KEY: "test",
  TWILIO_ACCOUNT_SID: "ACtest",
  TWILIO_AUTH_TOKEN: "test",
  TWILIO_VERIFY_SERVICE: "VAtest",
  PINATA_JWT: "test.".padEnd(120, "x"),
  PINATA_GATEWAY: "gateway.example",
  FILEBASE_KEY: "test",
  FILEBASE_SECRET: "test",
  FILEBASE_BUCKET: "test-bucket",
  ANCHOR_PROVIDER_URL: "http://localhost:8899",
  ANCHOR_WALLET: "/nonexistent-test-wallet.json",
};

export const config = load();
export default config;
