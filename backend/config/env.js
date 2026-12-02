// Central, validated configuration. Import `config` instead of reading process.env directly.
import dotenv from "dotenv";
import { z } from "zod";

// Tests must not pick up a developer's real credentials from backend/.env.
if (process.env.NODE_ENV !== "test") dotenv.config({ quiet: true });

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

  // Public URL of this API (used for the Google OAuth callback) and of the frontend (CORS + redirects).
  DOMAIN_LINK: z.url(),
  FRONTEND_LINK: z.url(),
  // Optional cookie Domain attribute, e.g. "starstone.rahul.kr" to share the cookie with api.starstone.rahul.kr.
  COOKIE_DOMAIN: z.string().optional(),

  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN_DAYS: z.coerce.number().int().positive().default(7),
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

  IPFS_URL: z.url(),
  SOLANA_PROGRAM_ID: z.string().min(32),
  ANCHOR_PROVIDER_URL: z.url(),
  ANCHOR_WALLET: z.string().min(1),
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
  IPFS_URL: "https://gateway.example/ipfs/",
  SOLANA_PROGRAM_ID: "Cfzj3oJn8E5vdmEThrb1s8c7M5FE6m9fRnNky8i98TZb",
  ANCHOR_PROVIDER_URL: "http://localhost:8899",
  ANCHOR_WALLET: "/nonexistent-test-wallet.json",
};

export const config = load();
export default config;
