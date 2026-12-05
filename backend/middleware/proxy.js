// In production the API sits behind the site's /api proxy (a Cloudflare Pages Function), which
// adds the shared PROXY_SECRET as the X-Starstone-Proxy header. Requests without it, i.e. made
// straight to the Cloud Run URL, get a plain 404. The proxy also sends the visitor's IP as
// X-Starstone-Client-IP; because only the proxy can reach us, that header can be trusted, and it
// becomes req.ip for rate limits (no guessing how many proxies added X-Forwarded-For entries).
import crypto from "node:crypto";
import config from "../config/env.js";

const HEADER = "x-starstone-proxy";
const CLIENT_IP = "x-starstone-client-ip";
const IP = /^[0-9a-f.:]{2,45}$/i;

export function requireProxy(req, res, next) {
  const secret = config.PROXY_SECRET;
  if (!secret) return next(); // local development
  const given = req.get(HEADER) ?? "";
  const ok = given.length === secret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return res.status(404).json({ status: "error", message: "Not found" });
  const ip = req.get(CLIENT_IP);
  if (ip && IP.test(ip)) Object.defineProperty(req, "ip", { value: ip, configurable: true });
  next();
}
