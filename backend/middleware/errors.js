import createError from "http-errors";
import { ZodError, z } from "zod";
import config from "../config/env.js";

/** Validates req[source] against a zod schema and replaces it with the parsed value. */
export const validate =
  (schema, source = "body") =>
  (req, res, next) => {
    const parsed = schema.safeParse(req[source] ?? {});
    if (!parsed.success) return next(parsed.error);
    if (source === "body") req.body = parsed.data;
    else req.validated = { ...req.validated, [source]: parsed.data };
    next();
  };

/**
 * State-changing requests must be JSON. Browsers can only send a cross-origin JSON request
 * after a CORS preflight, which our CORS policy rejects for unknown origins, so this blocks
 * form-based CSRF on top of the SameSite cookie.
 */
export function requireJson(req, res, next) {
  const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  if (unsafe && !req.is("application/json")) {
    return next(createError(415, "Requests must be sent as JSON."));
  }
  next();
}

export function notFound(req, res, next) {
  next(createError(404, "Not found"));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      status: "error",
      message: err.issues[0]?.message ?? "Invalid request",
      errors: z.flattenError(err).fieldErrors,
    });
  }
  // body-parser marks malformed JSON / oversized bodies with a 4xx status.
  const status = err.status ?? err.statusCode ?? 500;
  const expose = status < 500 && (err.expose ?? true);
  if (status >= 500) console.error(err);
  res.status(status).json({
    status: "error",
    message: expose ? err.message : "Something went wrong on our side. Please try again.",
    ...(config.NODE_ENV === "development" && status >= 500 ? { detail: String(err.message) } : {}),
  });
}
