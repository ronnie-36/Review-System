#!/usr/bin/env bash
# Uploads the backend's production settings and the server wallet to Secret Manager as new versions.
# Run after changing backend/.env or backend/.env.production, then redeploy (deploy-backend.sh).
source "$(dirname "$0")/config.sh"
TMP="$(mktemp)"; trap 'shred -u "$TMP" 2>/dev/null || rm -f "$TMP"' EXIT

node "$ROOT/deploy/build-env.mjs" "$TMP"
# Check the settings the way the server will, before uploading.
(cd "$ROOT/backend" && ENV_FILE="$TMP" NODE_ENV=production node -e 'import("./config/env.js").then(() => console.error("Settings are valid."))')
gcloud secrets versions add "$ENV_SECRET" --data-file "$TMP" --project "$PROJECT_ID" >/dev/null

WALLET="$(grep '^ANCHOR_WALLET=' "$ROOT/backend/.env" | cut -d= -f2-)"; WALLET="${WALLET/#\~/$HOME}"
[[ -f "$WALLET" ]] || { echo "Wallet file not found: $WALLET" >&2; exit 1; }
gcloud secrets versions add "$WALLET_SECRET" --data-file "$WALLET" --project "$PROJECT_ID" >/dev/null
echo "Uploaded new versions of $ENV_SECRET and $WALLET_SECRET."
