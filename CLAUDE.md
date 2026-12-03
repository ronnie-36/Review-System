# CLAUDE.md

**Starstone** ("ratings set in stone"): a decentralized review system. Users review real-world organizations picked from Google Maps. Review content goes to IPFS, the IPFS CIDs are written to a Solana (Anchor) program, and MySQL holds users and organization metadata. Formerly "AntiCor"; the frontend still shows the old name until the redesign.

## Layout

- `backend/`: Express 5 (ESM, `"type": "module"`), Node ≥22.
  - `app.js` builds the app (no `listen`); `bin/www.js` starts the server and handles SIGTERM. Tests import `app.js` directly.
  - `config/env.js`: **all config goes through here**, validated with zod at startup (fail-fast, with a list of bad or missing vars). Don't read `process.env` elsewhere.
  - `config/db.js` (`mysql2/promise` pool, `query()` helper), `config/twilio.js`, `config/solana/main.js`: all lazily initialized on first use.
  - `routes/`: `auth.js` (Google OAuth, phone OTP via Twilio Verify, `/auth/check`, `POST /auth/logout`), `review.js` (`/review/add`, `/review/byuser`, `/review/byorg/:id`), `org.js` (`/org/search`). Plus `GET /health`.
  - `services/`: `userService`, `orgService` (Places API (New) lookups), `reviewService` (IPFS reads + response shaping), `chainService` (**all** Solana access), `chainId` (HMAC pseudonyms for on-chain IDs), `verifyPhoneService`.
  - `middleware/`: `auth.js` (httpOnly JWT cookie session: `loadUser`, `requireUser`), `passport.js` (Google only), `rateLimits.js`, `errors.js` (`validate(schema)`, `requireJson` CSRF guard, JSON error handler).
  - `lib/validation.js`: zod schemas for every request body/param.
  - `config/solana/`: `lib.rs` (Anchor program source, reference only; there is no Anchor workspace in the repo), `idl.json` (used by the backend).
  - `schema/reviewsystem.sql`: MySQL schema (`users`, `Organization`), auto-applied by Docker Compose.
  - `test/`: `node:test` + supertest; no DB or external services needed.
- `frontend/`: Create React App (react-scripts 5), React 18, reactstrap/Bootstrap 5, react-router 6, react-toastify.
  - `src/pages/`: `Home` (map search), `Login`, `AddPhone`, `OrgView` (org details + reviews + add review), `UserDetails` (my reviews).
  - `src/apiHelpers/`: fetch wrappers for the backend. `review.js` still uploads to IPFS **directly from the browser** (Infura client; Infura IPFS shut down in Aug 2026, so it's being replaced with Pinata via the backend).
  - `src/components/js/OrgSearch.js`, `src/pages/js/orgMap.js`: Google Maps JS / Places setup (imperative, outside React; uses the legacy Places library).
- `docker-compose.yml`: local MySQL 8.4 on **127.0.0.1:3307**.

## Data flow

1. User selects a place on the map → `POST /org/search {place_id}` → backend returns the org from MySQL, or (signed in with a verified phone) fetches Place Details (Places API (New)) and inserts it.
2. Login: phone OTP (Twilio Verify) or Google OAuth → backend sets an **httpOnly** `jwt` cookie (HS256, `JWT_EXPIRES_IN_DAYS`). The frontend learns who is signed in from `GET /auth/check`. Google users must verify a phone (`/addphone`) before they can review (`requireUser()` → 403 otherwise).
3. Add review: the browser uploads text/media/captions to IPFS → sends CIDs to `POST /review/add` (validated: rating 1-5 int, CIDs, ≤5 media per type, org exists) → `chainService.createReview` lazily creates the org/user on-chain accounts if missing, then writes the review. The server wallet pays for and signs every transaction.
4. Read reviews: `fetchMultiple` over PDAs `review/<org PDA>/<i>` or `user_review/<user PDA>/<i>`, then text/captions from the IPFS gateway in parallel (a failed fetch marks that review `contentUnavailable` instead of failing the list). `reviewID` = the review's on-chain address.
- On-chain IDs: `HMAC-SHA256(CHAIN_ID_SECRET, "<user|org>:<id>")`, truncated to 24 bytes, base64url = 32 chars (the max PDA seed length). It's one-way: org lookups from chain go through `Organization.chainID`. **Changing `CHAIN_ID_SECRET` orphans all on-chain data.**

## Running locally

```bash
docker compose up -d db                       # MySQL on 127.0.0.1:3307, schema auto-applied
cd backend && npm install && npm run dev      # port 5000; needs backend/.env (see .env.example)
cd backend && npm test                        # no DB/network needed
cd frontend && npm install && npm start       # port 3000; needs frontend/.env:
#   REACT_APP_BACKEND_URL (with trailing slash), REACT_APP_GOOGLE_MAP_API_KEY, REACT_APP_IPFS_URL,
#   REACT_APP_PROJECT_ID / REACT_APP_API_KEY_SECRET (Infura; to be removed)
```

Toolchain: Node 24 via nvm for the backend (non-interactive shells need `source ~/.nvm/nvm.sh`). The frontend still builds with the system Node 16 / npm 8 (`/usr/local/bin`), which keeps `frontend/package-lock.json` at lockfile v2. Also installed: solana-cli 1.13.5, anchor-cli 0.25.0, rustc 1.62.1 (old; the upgrade goes with the program redeploy), Docker 28. A system MySQL also listens on 3306.

## Conventions

- Backend: ESM imports with explicit `.js` extensions; async/await everywhere (Express 5 forwards rejected promises to the error handler, so no try/catch boilerplate in routes); throw `http-errors` (`createError(404, "...")`) for user-facing errors; validate input with `validate(schema)` from `middleware/errors.js`; all errors respond as JSON `{status: "error", message}`.
- Some response bodies and messages are matched exactly by the current frontend ("added", "Org Not Found", "User already has a phone registered.", "Phone number exists.", "Wrong OTP"). Keep them until the frontend is updated.
- Frontend: function components + hooks, plain CSS files per page/component in `css/` subfolders, toasts for user feedback.
- `.env` files are git-ignored. Never commit secrets. `REACT_APP_*` values are bundled into the public JS, so they are **not** secret.

## Known issues (remove entries as they are fixed)

- The deployed devnet program accepts transactions from any signer (the deployed binary predates the access-control commit), and `lib.rs`'s access-control syntax `#[account(mut), address = ...]` is not valid Anchor. Fix both in the program redeploy.
- The on-chain review PDA seed uses `review_count as u8`, so it wraps after 256 reviews per org/user. The backend refuses with 409 at 256 (`chainService.MAX_REVIEWS_PER_ACCOUNT`); the redeploy should use a u64 seed.
- `@project-serum/anchor` 0.25 is deprecated and pulls in known-vulnerable transitive deps (npm audit: toml, uuid, jayson). Replace with `@coral-xyz/anchor` alongside the redeploy.
- The browser uploads to IPFS with Infura credentials in the bundle, and the server can't validate review text (it only receives CIDs). Planned: the backend pins review JSON to Pinata; media goes direct to Pinata via signed upload URLs.
- Google OAuth has no `state` parameter (no sessions), so login CSRF is possible.
- Rate limits are in-memory per instance.
- The frontend uses the legacy Google Places JS library (Autocomplete / PlacesService), which new Google Cloud projects may not be able to enable.
