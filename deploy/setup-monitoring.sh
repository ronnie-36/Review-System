#!/usr/bin/env bash
# PAID, optional: email alerts for the live site in Cloud Monitoring. Not run today: the free alerts
# are GitHub Actions workflows (.github/workflows/uptime.yml and wallet.yml). Safe to run again.
#   deploy/setup-monitoring.sh you@example.com
# 1. Uptime check: GET $SITE_URL/api/health from 3 regions every 15 min (through Cloudflare and the
#    proxy, so it covers the whole path). Alert when more than one region fails.
# 2. Low wallet: the repair job (every 6 hours) logs `wallet_low` below WALLET_LOW_SOL. Alert on that
#    log entry, at most one email per 6 hours.
# Cost: alerting bills about $0.10 a month per condition (two here); uptime checks are within the
# free allowance.
source "$(dirname "$0")/config.sh"
EMAIL="${1:-${ALERT_EMAIL:-}}"
[[ "$EMAIL" == *@* ]] || { echo "Usage: deploy/setup-monitoring.sh you@example.com" >&2; exit 1; }
HOST="${SITE_URL#https://}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# Email channel (reused if one for this address exists).
CHANNEL="$(gcloud beta monitoring channels list --project "$PROJECT_ID" \
  --filter "type=\"email\" AND labels.email_address=\"$EMAIL\"" --format 'value(name)' | head -1)"
if [[ -z "$CHANNEL" ]]; then
  CHANNEL="$(gcloud beta monitoring channels create --project "$PROJECT_ID" --type email \
    --display-name "Starstone alerts" --channel-labels "email_address=$EMAIL" --format 'value(name)')"
fi
echo "Email channel: $CHANNEL"

# Uptime check.
UPTIME_NAME="Starstone site"
CHECK="$(gcloud monitoring uptime list-configs --project "$PROJECT_ID" \
  --filter "displayName=\"$UPTIME_NAME\"" --format 'value(name)' | head -1)"
if [[ -z "$CHECK" ]]; then
  gcloud monitoring uptime create "$UPTIME_NAME" --project "$PROJECT_ID" \
    --resource-type uptime-url --resource-labels "host=$HOST,project_id=$PROJECT_ID" \
    --protocol https --path /api/health --period 15 --timeout 20 \
    --regions asia-pacific,europe,usa-oregon \
    --matcher-content '"status":"ok"' --matcher-type contains-string
  CHECK="$(gcloud monitoring uptime list-configs --project "$PROJECT_ID" \
    --filter "displayName=\"$UPTIME_NAME\"" --format 'value(name)' | head -1)"
fi
CHECK_ID="${CHECK##*/}"
echo "Uptime check: $CHECK_ID"

policy_exists() {
  [[ -n "$(gcloud monitoring policies list --project "$PROJECT_ID" --filter "displayName=\"$1\"" --format 'value(name)')" ]]
}

if ! policy_exists "Starstone site is down"; then
  cat > "$TMP/uptime.json" <<JSON
{
  "displayName": "Starstone site is down",
  "documentation": { "mimeType": "text/markdown",
    "content": "$SITE_URL/api/health is failing from more than one region. Check Cloud Run (service $SERVICE) logs and the Cloudflare Pages project." },
  "combiner": "OR",
  "conditions": [{
    "displayName": "Health check failing",
    "conditionThreshold": {
      "filter": "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.check_id=\"$CHECK_ID\"",
      "aggregations": [{ "alignmentPeriod": "1200s", "perSeriesAligner": "ALIGN_NEXT_OLDER",
        "crossSeriesReducer": "REDUCE_COUNT_FALSE", "groupByFields": ["resource.label.host"] }],
      "comparison": "COMPARISON_GT", "thresholdValue": 1, "duration": "0s",
      "trigger": { "count": 1 }
    }
  }],
  "alertStrategy": { "autoClose": "86400s" },
  "notificationChannels": ["$CHANNEL"]
}
JSON
  gcloud monitoring policies create --project "$PROJECT_ID" --policy-from-file "$TMP/uptime.json" --format 'value(name)'
fi

if ! policy_exists "Starstone wallet is low"; then
  cat > "$TMP/wallet.json" <<JSON
{
  "displayName": "Starstone wallet is low",
  "documentation": { "mimeType": "text/markdown",
    "content": "The server wallet pays for every review. Top it up at https://faucet.solana.com (devnet). The log entry has the address and balance." },
  "combiner": "OR",
  "conditions": [{
    "displayName": "wallet_low logged",
    "conditionMatchedLog": {
      "filter": "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"$REPAIR_JOB\" AND jsonPayload.event=\"wallet_low\""
    }
  }],
  "alertStrategy": { "notificationRateLimit": { "period": "21600s" }, "autoClose": "604800s" },
  "notificationChannels": ["$CHANNEL"]
}
JSON
  gcloud monitoring policies create --project "$PROJECT_ID" --policy-from-file "$TMP/wallet.json" --format 'value(name)'
fi
echo "Monitoring set up. Alerts go to $EMAIL."
