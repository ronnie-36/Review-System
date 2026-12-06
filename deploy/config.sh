# Shared settings for the deploy scripts. Sourced, not run.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
[[ -n "$PROJECT_ID" ]] || { echo "No Google Cloud project: run gcloud config set project YOUR_PROJECT_ID" >&2; exit 1; }
REGION="asia-south1"                       # Mumbai
SERVICE="starstone-api"                    # Cloud Run service (the backend)
REPAIR_JOB="starstone-repair"              # Cloud Run job: IPFS repair queue
SERVICE_ACCOUNT="starstone-api@${PROJECT_ID}.iam.gserviceaccount.com"
ENV_SECRET="starstone-env"                 # Secret Manager: the backend's settings file
WALLET_SECRET="starstone-wallet"           # Secret Manager: the server wallet keypair
SITE_URL="https://starstone.rahul.kr"
PAGES_PROJECT="starstone"                  # Cloudflare Pages project (frontend/wrangler.toml)
SECRET_MOUNTS="/secrets/env/.env=${ENV_SECRET}:latest,/secrets/wallet/id.json=${WALLET_SECRET}:latest"
