#!/usr/bin/env bash
# Builds backend/ with Cloud Build and deploys it to Cloud Run, then deploys the repair job (every 6 hours)
# (same image) and its schedule. Prints the service URL for the site's proxy (BACKEND_ORIGIN).
source "$(dirname "$0")/config.sh"

gcloud run deploy "$SERVICE" --source "$ROOT/backend" --region "$REGION" --project "$PROJECT_ID" \
  --service-account "$SERVICE_ACCOUNT" --allow-unauthenticated \
  --set-secrets "$SECRET_MOUNTS" --set-env-vars "ENV_FILE=/secrets/env/.env" \
  --cpu 1 --memory 512Mi --concurrency 40 --min-instances 0 --max-instances 3 --cpu-boost --timeout 60

IMAGE="$(gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT_ID" --format 'value(spec.template.spec.containers[0].image)')"
gcloud run jobs deploy "$REPAIR_JOB" --image "$IMAGE" --region "$REGION" --project "$PROJECT_ID" \
  --service-account "$SERVICE_ACCOUNT" --set-secrets "$SECRET_MOUNTS" --set-env-vars "ENV_FILE=/secrets/env/.env" \
  --command node --args scripts/repair-storage.js --max-retries 0 --task-timeout 600

# The scheduler runs the job every 6 hours (00:17, 06:17, 12:17, 18:17 IST), as the backend's
# service account. (The scheduler job keeps its original name, "-hourly".)
gcloud run jobs add-iam-policy-binding "$REPAIR_JOB" --region "$REGION" --project "$PROJECT_ID" \
  --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/run.invoker >/dev/null
JOB_URI="https://run.googleapis.com/v2/projects/${PROJECT_ID}/locations/${REGION}/jobs/${REPAIR_JOB}:run"
if gcloud scheduler jobs describe "${REPAIR_JOB}-hourly" --location "$REGION" --project "$PROJECT_ID" >/dev/null 2>&1; then
  ACTION=update
else
  ACTION=create
fi
gcloud scheduler jobs "$ACTION" http "${REPAIR_JOB}-hourly" --location "$REGION" --project "$PROJECT_ID" \
  --schedule "17 */6 * * *" --time-zone "Asia/Kolkata" --uri "$JOB_URI" --http-method POST \
  --oauth-service-account-email "$SERVICE_ACCOUNT"

URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT_ID" --format 'value(status.url)')"
echo "Backend: $URL"
echo "Direct requests get 404 (only the site's /api proxy may call it). Health: $URL/health"
