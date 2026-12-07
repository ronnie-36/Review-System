// Redis (Upstash in production) for shared rate-limit counters, idempotency keys and caches.
//
// Calls never hang a request: if Redis isn't ready within ~2s they throw RedisUnavailableError,
// and each caller decides whether that means "let it through" (caches, general rate limits) or
// "refuse" (OTP and review rate limits, idempotency keys).
//
// Without REDIS_URL (local dev, tests) `kv` uses per-process memory instead.
import { createClient } from "redis";
import config from "./env.js";

export class RedisUnavailableError extends Error {
  constructor() {
    super("Redis is unavailable");
    this.status = 503;
    this.expose = true;
    this.message = "This is temporarily unavailable. Please try again in a minute.";
  }
}

let client;
let connecting;
let lastErrorLog = 0;

function ensureClient() {
  if (!client) {
    client = createClient({
      url: config.REDIS_URL,
      socket: {
        connectTimeout: 5_000,
        reconnectStrategy: (retries) => Math.min(retries * 200, 5_000),
      },
      // Fail fast while disconnected instead of queueing commands until a reconnect.
      disableOfflineQueue: true,
    });
    client.on("error", (err) => {
      if (Date.now() - lastErrorLog > 30_000) {
        lastErrorLog = Date.now();
        console.error("Redis error:", err.message);
      }
    });
    connecting = client.connect().catch(() => {});
  }
  return client;
}

/** A connected node-redis client. Throws RedisUnavailableError if it isn't ready within ~2s. */
export async function getRedis() {
  const c = ensureClient();
  if (!c.isReady) {
    await Promise.race([connecting, new Promise((r) => setTimeout(r, 2_000).unref())]);
    if (!c.isReady) throw new RedisUnavailableError();
  }
  return c;
}

export const usingRedis = () => Boolean(config.REDIS_URL);

export async function closeRedis() {
  if (client?.isOpen) await client.quit().catch(() => {});
  client = undefined;
}

// --- Small key-value API with a memory fallback --------------------------------------------

const memory = new Map(); // key -> { value, expiresAt }
const memGet = (key) => {
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt && hit.expiresAt < Date.now()) {
    memory.delete(key);
    return null;
  }
  return hit.value;
};

export const kv = {
  async get(key) {
    if (!usingRedis()) return memGet(key);
    return (await getRedis()).get(key);
  },

  /** Sets a value with a TTL. With `onlyIfAbsent`, returns false if the key already existed. */
  async set(key, value, ttlSeconds, { onlyIfAbsent = false } = {}) {
    if (!usingRedis()) {
      if (onlyIfAbsent && memGet(key) !== null) return false;
      memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
      return true;
    }
    const result = await (await getRedis()).set(key, value, {
      expiration: { type: "EX", value: ttlSeconds },
      ...(onlyIfAbsent ? { condition: "NX" } : {}),
    });
    return result === "OK";
  },

  /** Increments an integer counter (creating it at 1) and returns the new value. */
  async incr(key) {
    if (!usingRedis()) {
      const next = Number(memGet(key) ?? 0) + 1;
      memory.set(key, { value: String(next) });
      return next;
    }
    return (await getRedis()).incr(key);
  },

  /** Reads and deletes a key in one step (single-use values such as challenges); null if absent. */
  async take(key) {
    if (!usingRedis()) {
      const value = memGet(key);
      memory.delete(key);
      return value ?? null;
    }
    return (await getRedis()).getDel(key);
  },

  async del(...keys) {
    if (!usingRedis()) return keys.forEach((k) => memory.delete(k));
    await (await getRedis()).del(keys);
  },

  /** Adds a member to a set (used as a simple retry queue). */
  async addToSet(key, member) {
    if (!usingRedis()) {
      const set = memGet(key) ?? new Set();
      set.add(member);
      memory.set(key, { value: set });
      return;
    }
    await (await getRedis()).sAdd(key, member);
  },

  async setMembers(key) {
    if (!usingRedis()) return [...(memGet(key) ?? [])];
    return (await getRedis()).sMembers(key);
  },

  async removeFromSet(key, member) {
    if (!usingRedis()) return memGet(key)?.delete(member);
    await (await getRedis()).sRem(key, member);
  },
};
