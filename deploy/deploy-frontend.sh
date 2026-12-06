#!/usr/bin/env bash
# Builds the site and publishes it to Cloudflare Pages (with the /api proxy in frontend/functions).
#   deploy/deploy-frontend.sh                 build and publish
#   deploy/deploy-frontend.sh --set-proxy     also (re)set the proxy's BACKEND_ORIGIN and PROXY_SECRET
# Needs `npx wrangler login` once. Maps keys come from frontend/.env (VITE_* values are public).
source "$(dirname "$0")/config.sh"
cd "$ROOT/frontend"

if [[ "${1:-}" == "--set-proxy" ]]; then
  ORIGIN="$(gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT_ID" --format 'value(status.url)')"
  SECRET="$(grep '^PROXY_SECRET=' "$ROOT/backend/.env.production" | cut -d= -f2-)"
  [[ -n "$ORIGIN" && -n "$SECRET" ]] || { echo "Deploy the backend and push secrets first." >&2; exit 1; }
  printf '%s' "$ORIGIN" | npx wrangler pages secret put BACKEND_ORIGIN --project-name "$PAGES_PROJECT"
  printf '%s' "$SECRET" | npx wrangler pages secret put PROXY_SECRET --project-name "$PAGES_PROJECT"
fi

VITE_BACKEND_URL=/api/ npm run build
npx wrangler pages deploy dist --project-name "$PAGES_PROJECT" --branch main --commit-dirty=true
echo "Published. Live at $SITE_URL once the DNS record points at ${PAGES_PROJECT}.pages.dev."
