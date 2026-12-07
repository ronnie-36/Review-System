# Deploying Starstone

```
browser ──https──▶ starstone.rahul.kr  (Cloudflare Pages: the site)
                     └─ /api/* ──▶ Pages Function (frontend/functions/api) ──▶ Cloud Run "starstone-api" (Mumbai)
                                                                                 ├─ TiDB (MySQL), Upstash (Redis)
                                                                                 ├─ Solana devnet (Helius, public RPC as fallback)
                                                                                 └─ Pinata + Filebase (IPFS)
Cloud Scheduler (every 6 h) ──▶ Cloud Run job "starstone-repair" (IPFS repair queue, wallet balance check)
Cloudflare Worker "starstone-alert-timer" (cron) ──▶ GitHub Actions: every 30 min /api/health, daily wallet
                                                  balance; a failed run emails you (free)
```

- The site and its API share one origin, so the session cookie is first-party and there's no CORS. Cloud Run
  can't attach a custom domain in asia-south1, which is the other reason the API isn't on a subdomain.
- The backend only answers requests carrying the proxy's shared secret (`PROXY_SECRET`, header
  `X-Starstone-Proxy`); anything sent straight to the Cloud Run URL gets 404. The proxy passes the visitor's
  IP in `X-Starstone-Client-IP`, which rate limits use.
- Settings: `backend/.env` overlaid with `backend/.env.production` (git-ignored) and fixed production values
  (`deploy/build-env.mjs`), uploaded as one Secret Manager secret and mounted as a file (`ENV_FILE`). The server
  wallet is a second secret, mounted at `/secrets/wallet/id.json`.

## First time

Prerequisites (see the tracker): TiDB values, the Helius URL in `backend/.env.production`; gcloud installed and
signed in (`gcloud auth login`, `gcloud config set project …`); a Cloudflare account (`npx wrangler login`).

```bash
deploy/setup-gcp.sh                       # APIs, service account, empty secrets
node deploy/copy-db.mjs                   # dry run: what will be copied to TiDB
node deploy/copy-db.mjs --apply           # create tables on TiDB, copy places and accounts
deploy/push-secrets.sh                    # settings + wallet -> Secret Manager (generates PROXY_SECRET once)
deploy/deploy-backend.sh                  # build and deploy the API, the repair job and its schedule
cd frontend && npx wrangler pages project create starstone --production-branch main && cd ..
deploy/deploy-frontend.sh --set-proxy     # point the proxy at the API, build and publish the site
gh variable set STARSTONE_WALLET --body "$(solana address)"   # for the daily wallet check (GitHub Actions)
deploy/deploy-alert-timer.sh --set-token  # starts the alert workflows on time (paste a GitHub token, see below)
```

Then in Cloudflare: Pages → starstone → Custom domains → add `starstone.rahul.kr`, and add the DNS record it
shows (a CNAME to `starstone.pages.dev`) wherever rahul.kr's DNS is managed. https is automatic.

Check: `https://starstone.rahul.kr/api/health` → `{"status":"ok"}`; the Cloud Run URL itself → 404 (except `/health`).

## Releasing changes

```bash
deploy/deploy-backend.sh                  # backend changed
deploy/deploy-frontend.sh                 # site changed
deploy/push-secrets.sh && deploy/deploy-backend.sh   # a setting or key changed
```

Schema changes: run the new file in `backend/schema/migrations/` against TiDB before deploying the backend.

## If something fails

- `gcloud run deploy --source` permission errors on a new project: grant the default compute service account
  `roles/cloudbuild.builds.builder` (Cloud Build runs as it), then retry.
- The site shows "Starstone is being set up": the proxy's `BACKEND_ORIGIN`/`PROXY_SECRET` aren't set; run
  `deploy/deploy-frontend.sh --set-proxy`.
- Every API call 404s through the site: `PROXY_SECRET` differs between the backend secret and Pages; run
  `deploy/push-secrets.sh`, `deploy/deploy-backend.sh`, then `deploy/deploy-frontend.sh --set-proxy`.
- Alerts are free GitHub Actions workflows (`.github/workflows/uptime.yml`, `wallet.yml`). GitHub's own schedules
  are best effort (runs come hours late or not at all), so the Cloudflare Worker `starstone-alert-timer`
  (`deploy/alert-timer/`, Cron Triggers, free plan) starts them on time with `workflow_dispatch`; the schedules
  stay in the workflows as a backup. A failed run emails the owner of the Worker's `GITHUB_TOKEN` (GitHub →
  Settings → Notifications → Actions). The token is a fine-grained personal access token for this repository
  only, permission "Actions: Read and write"; when it expires, make a new one and run
  `deploy/deploy-alert-timer.sh --set-token`. If runs stop appearing under Actions, check the Worker's logs
  (Cloudflare → Workers → starstone-alert-timer). Schedule changes: edit both `wrangler.toml` and `worker.js`
  (a test checks), then `deploy/deploy-alert-timer.sh`. `deploy/setup-monitoring.sh <email>` sets up
  the same alerts in Cloud Monitoring instead (about $0.10 a month per alert, so not used).
- "Server wallet is low" failure: top up the server wallet (devnet: https://faucet.solana.com). The threshold is
  `WALLET_LOW_SOL` (default 2). Each repair job run logs the balance (`Server wallet: … SOL`).
- Logs: Cloud Run → starstone-api → Logs (`Server-Timing` headers show slow review posts).
