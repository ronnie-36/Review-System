# CLAUDE.md

**Starstone** ("ratings set in stone"): a decentralized review system. Users review real-world organizations picked from Google Maps. Each review is a JSON document on IPFS whose CID, rating and timestamp are written to a Solana (Anchor) program; MySQL holds users and organization metadata. Formerly "AntiCor"; the frontend still shows the old name until the redesign.

## Layout

- `programs/starstone/`: the Anchor 1.2.2 program (`Anchor.toml` and the Cargo workspace are at the repo root). The devnet program ID is `9uhrARiH4dD8xjqhZKMLBtppcrqNvQ5Qgv1VdUoda7Fy`. Its keypair is in `target/deploy/` (git-ignored; back it up).
  - `src/lib.rs`: `initialize` (the upgrade authority records the `admin`), `set_admin`, `create_organization`, `create_user`, `create_review`. All writes require the `Config.admin` signer. Reviews are never modified or deleted.
  - `tests/starstone.rs`: LiteSVM integration tests against the built `.so`.
- `backend/`: Express 5 (ESM, `"type": "module"`), Node ≥22.
  - `app.js` builds the app (no `listen`); `bin/www.js` starts the server and handles SIGTERM. Tests import `app.js` directly.
  - `config/env.js`: **all config goes through here**, validated with zod at startup (fail-fast, with a list of bad or missing vars). Don't read `process.env` elsewhere.
  - `config/db.js` (`mysql2/promise` pool, `query()` helper), `config/twilio.js`, `config/solana/main.js` (`@anchor-lang/core`): all lazily initialized on first use.
  - `config/solana/idl.json`: a copy of `target/idl/starstone.json`. The program address comes from it.
  - `routes/`: `auth.js` (Google OAuth, phone OTP via Twilio Verify, `/auth/check`, `POST /auth/logout`), `review.js` (`/review/add`, `/review/byuser`, `/review/byorg/:id`), `org.js` (`/org/search`). Plus `GET /health`.
  - `services/`: `userService`, `orgService` (Places API (New) lookups), `reviewService` (builds/reads review documents, response shaping), `chainService` (**all** Solana access), `ipfsService` (gateway reads, `pinJson`), `chainId` (HMAC pseudonyms for on-chain IDs), `verifyPhoneService`.
  - `middleware/`: `auth.js` (httpOnly JWT cookie session: `loadUser`, `requireUser`), `passport.js` (Google only), `rateLimits.js`, `errors.js` (`validate(schema)`, `requireJson` CSRF guard, JSON error handler).
  - `lib/validation.js`: zod schemas for every request body/param and for the IPFS review document (`starstone.review/1`).
  - `scripts/init-program.js`: one-time `initialize` after deploying the program (idempotent).
  - `schema/reviewsystem.sql`: MySQL schema (`users`, `Organization`), auto-applied by Docker Compose.
  - `test/`: `node:test` + supertest; no DB or network needed.
- `frontend/`: Create React App (react-scripts 5), React 18, reactstrap/Bootstrap 5, react-router 6, react-toastify.
  - `src/pages/`: `Home` (map search), `Login`, `AddPhone`, `OrgView` (org details + reviews + add review), `UserDetails` (my reviews).
  - `src/apiHelpers/`: fetch wrappers for the backend. `review.js` still uploads to Infura IPFS from the browser (Infura shut down in Aug 2026) and sends the old review payload, so posting from the UI is broken until the uploads PR.
  - `src/components/js/OrgSearch.js`, `src/pages/js/orgMap.js`: Google Maps JS / Places setup (imperative, outside React; uses the legacy Places library).
- `docker-compose.yml`: local MySQL 8.4 on **127.0.0.1:3307**.

## Data flow

1. User selects a place on the map → `POST /org/search {place_id}` → backend returns the org from MySQL, or (signed in with a verified phone) fetches Place Details (Places API (New)) and inserts it. `chainID` and `chainAddress` (the org PDA) are stored.
2. Login: phone OTP (Twilio Verify) or Google OAuth → backend sets an **httpOnly** `jwt` cookie (HS256, `JWT_EXPIRES_IN_DAYS`). The frontend learns who is signed in from `GET /auth/check`. Google users must verify a phone (`/addphone`) before they can review (`requireUser()` → 403 otherwise).
3. Add review: `POST /review/add {org, rating, text, images/videos/audios: [{cid, caption}]}`. Media is uploaded to IPFS first; text and captions are plain strings validated by the server. The server builds a `starstone.review/1` JSON document, pins it (`ipfsService.pinJson`), then `chainService.createReview(rating, documentCid)`. Org and user accounts are created on-chain lazily at the first review. The server wallet (= `Config.admin`) pays for and signs every transaction.
4. Read reviews: `fetchMultiple` over PDAs `review/<org PDA>/<u64 LE index>` or `user_review/<user PDA>/<u64 LE index>`, newest first, then each document from the IPFS gateway in parallel (re-validated; a bad or missing one marks that review `contentUnavailable`). `reviewID` = the review's on-chain address; `time` = on-chain `created_at` (cluster clock).
- On-chain IDs: `HMAC-SHA256(CHAIN_ID_SECRET, "<user|org>:<id>")`, truncated to 24 bytes, base64url = 32 chars (the max PDA seed length). It's one-way: user reviews map back to orgs via `Organization.chainAddress`. **Changing `CHAIN_ID_SECRET` orphans all on-chain data.**

## Running locally

```bash
docker compose up -d db                       # MySQL on 127.0.0.1:3307, schema auto-applied
cd backend && npm install && npm run dev      # port 5000; needs backend/.env (see .env.example)
cd backend && npm test                        # no DB/network needed
cd frontend && npm install && npm start       # port 3000; needs frontend/.env:
#   REACT_APP_BACKEND_URL (with trailing slash), REACT_APP_GOOGLE_MAP_API_KEY, REACT_APP_IPFS_URL,
#   REACT_APP_PROJECT_ID / REACT_APP_API_KEY_SECRET (Infura; to be removed)
```

Program (toolchain on PATH: `~/.local/share/solana/install/active_release/bin`, `~/.avm/bin`, `~/.cargo/bin`):

```bash
anchor build                                   # target/deploy/starstone.so + target/idl/starstone.json
cargo test -p starstone --features test-sbf    # LiteSVM tests (run anchor build first)
cp target/idl/starstone.json backend/config/solana/idl.json   # after any program change
anchor deploy --provider.cluster devnet        # upgrade authority = ~/.config/solana/id.json
cd backend && node scripts/init-program.js     # once per fresh deployment / cluster
# Full local chain: solana-test-validator --upgradeable-program <ID> target/deploy/starstone.so $(solana address)
#   then run init-program.js with ANCHOR_PROVIDER_URL=http://127.0.0.1:8899
```

Toolchain: Node 24 via nvm for the backend (non-interactive shells need `source ~/.nvm/nvm.sh`). The frontend still builds with the system Node 16 / npm 8 (`/usr/local/bin`), which keeps `frontend/package-lock.json` at lockfile v2. Rust 1.100, Agave 4.1.2, Anchor 1.2.2 via avm (Anchor 0.25 is still installed in avm, unused). Docker 28. A system MySQL also listens on 3306. **Don't write test data to the devnet program** (it's permanent); use the local validator.

## Conventions

- Backend: ESM imports with explicit `.js` extensions; async/await everywhere (Express 5 forwards rejected promises to the error handler, so no try/catch boilerplate in routes); throw `http-errors` (`createError(404, "...")`) for user-facing errors; validate input with `validate(schema)` from `middleware/errors.js`; all errors respond as JSON `{status: "error", message}`.
- Some response bodies and messages are matched exactly by the current frontend ("added", "Org Not Found", "User already has a phone registered.", "Phone number exists.", "Wrong OTP"). Keep them until the frontend is updated.
- Program: every new write instruction must check `Config.admin` (`has_one = admin`). Never add instructions that modify or close reviews. Account sizes use `#[derive(InitSpace)]`.
- Frontend: function components + hooks, plain CSS files per page/component in `css/` subfolders, toasts for user feedback.
- `.env` files are git-ignored. Never commit secrets. `REACT_APP_*` values are bundled into the public JS, so they are **not** secret.

## Known issues (remove entries as they are fixed)

- `ipfsService.pinJson` isn't implemented yet (Pinata), so `POST /review/add` returns 503. The frontend also still uses Infura and the old payload shape.
- `@anchor-lang/core` 1.2.2 constructs `SendTransactionError` with an outdated signature, so failed sends surface as "Unknown action 'undefined'" without logs. `chainService.createReview` works around this by checking whether the target slot was taken.
- `backend/package.json` `overrides` force patched `toml`, `uuid` and `stream-json` under `@anchor-lang/core`. Re-check them when upgrading Anchor.
- The upgrade authority and the admin are currently the same hot wallet. Before mainnet: move the upgrade authority to a cold key or multisig (or make the program immutable), and keep only the admin key on the server.
- The old devnet program `Cfzj3oJn8E5vdmEThrb1s8c7M5FE6m9fRnNky8i98TZb` is abandoned (it accepts any signer). It's left deployed.
- Google OAuth has no `state` parameter (no sessions), so login CSRF is possible.
- Rate limits are in-memory per instance.
- The frontend uses the legacy Google Places JS library (Autocomplete / PlacesService), which new Google Cloud projects may not be able to enable.
