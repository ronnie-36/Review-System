// Cloudflare Pages Function: forwards /api/* to the backend on Cloud Run, the same way Vite's dev
// proxy does locally. The site and its API share one origin (https://starstone.rahul.kr), so the
// session cookie is first-party and no CORS is involved. (Cloud Run can't use a custom domain in
// asia-south1, which is the other reason the API isn't on a subdomain.)
//
// Settings (Cloudflare Pages project, Settings → Variables and Secrets):
//   BACKEND_ORIGIN  the Cloud Run URL, e.g. https://starstone-api-xxxx.a.run.app
//   PROXY_SECRET    same value as the backend's PROXY_SECRET; the backend refuses requests without it
export async function onRequest({ request, env }) {
  if (!env.BACKEND_ORIGIN || !env.PROXY_SECRET) {
    return Response.json({ status: "error", message: "Starstone is being set up. Please try again soon." }, { status: 503 });
  }
  const url = new URL(request.url);
  const target = new URL(url.pathname.replace(/^\/api(?=\/|$)/, "") + url.search, env.BACKEND_ORIGIN);

  const headers = new Headers(request.headers);
  headers.delete("host");
  for (const name of [...headers.keys()]) if (name.startsWith("cf-") || name === "x-forwarded-for") headers.delete(name);
  // The visitor's IP, for the backend's rate limits (it trusts this header because of the secret).
  headers.set("x-starstone-client-ip", request.headers.get("cf-connecting-ip") ?? "");
  headers.set("x-forwarded-proto", "https");
  headers.set("x-starstone-proxy", env.PROXY_SECRET);

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: "manual", // pass redirects (e.g. Google sign-in) through to the browser
  });
  return new Response(response.body, response);
}
