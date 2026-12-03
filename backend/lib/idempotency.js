// Makes a POST safe to retry. The browser sends an Idempotency-Key header (a random id per
// submission). The first request with a key runs; a retry with the same key gets the first
// result back instead of doing the work twice (for reviews: a second permanent on-chain entry).
//
// Fails closed: if Redis is unreachable the request is refused with 503 rather than risking a
// duplicate.
import createError from "http-errors";
import { kv } from "../config/redis.js";
import { idempotencyKey } from "./validation.js";

const PENDING_SECONDS = 5 * 60; // longest a submission can take before a retry may run it again
const RESULT_SECONDS = 24 * 60 * 60;

/**
 * Runs `work` at most once per (scope, user, Idempotency-Key) and sends its result as JSON with
 * `status` (default 201). Retries receive the stored result with status 200.
 */
export async function onceForKey(req, res, scope, work, { status = 201 } = {}) {
  const parsed = idempotencyKey.safeParse(req.get("Idempotency-Key") ?? "");
  if (!parsed.success) throw createError(400, "Missing or invalid Idempotency-Key header.");
  const key = `idem:${scope}:${req.user.id}:${parsed.data}`;

  const claimed = await kv.set(key, JSON.stringify({ state: "pending" }), PENDING_SECONDS, { onlyIfAbsent: true });
  if (!claimed) {
    const previous = JSON.parse((await kv.get(key)) ?? "null");
    if (previous?.state === "done") {
      return res.status(200).set("Idempotent-Replayed", "true").json(previous.body);
    }
    throw createError(409, "This is still being processed. Please wait a moment.");
  }

  let body;
  try {
    body = await work();
  } catch (err) {
    await kv.del(key).catch(() => {}); // let the user retry after a failure
    throw err;
  }
  await kv.set(key, JSON.stringify({ state: "done", body }), RESULT_SECONDS).catch(() => {});
  res.status(status).json(body);
}
