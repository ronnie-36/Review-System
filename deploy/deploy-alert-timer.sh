#!/usr/bin/env bash
# Deploys the Cloudflare Worker that starts the alert workflows on time (deploy/alert-timer).
#   deploy/deploy-alert-timer.sh               deploy (or update) the Worker
#   deploy/deploy-alert-timer.sh --set-token   also store GITHUB_TOKEN (asks you to paste it; never echoed)
# The token: a GitHub fine-grained personal access token for this repository only, with
# "Actions: Read and write" (nothing else). Failed runs it starts email the token's owner.
source "$(dirname "$0")/config.sh"
cd "$ROOT/frontend"   # uses the wrangler installed for the site
CONFIG="$ROOT/deploy/alert-timer/wrangler.toml"

if [[ "${1:-}" == "--set-token" ]]; then
  npx wrangler secret put GITHUB_TOKEN --config "$CONFIG"
fi
npx wrangler deploy --config "$CONFIG"
echo "Alert timer deployed. Logs: Cloudflare dashboard → Workers → starstone-alert-timer → Logs."
