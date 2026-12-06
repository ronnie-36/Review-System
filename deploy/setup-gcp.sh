#!/usr/bin/env bash
# One-time Google Cloud setup: APIs, a service account for the backend, and empty secrets.
# Safe to run again.
source "$(dirname "$0")/config.sh"

echo "Project $PROJECT_ID, region $REGION"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com --project "$PROJECT_ID"

if ! gcloud iam service-accounts describe "$SERVICE_ACCOUNT" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud iam service-accounts create starstone-api --display-name "Starstone API" --project "$PROJECT_ID"
fi

for secret in "$ENV_SECRET" "$WALLET_SECRET"; do
  if ! gcloud secrets describe "$secret" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud secrets create "$secret" --replication-policy automatic --project "$PROJECT_ID"
  fi
  gcloud secrets add-iam-policy-binding "$secret" --project "$PROJECT_ID" \
    --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/secretmanager.secretAccessor >/dev/null
done
echo "Done. Next: deploy/push-secrets.sh"
