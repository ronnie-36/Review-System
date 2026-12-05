# CLAUDE.md

**Starstone** ("ratings set in stone"): a decentralized review system. Users review real-world organizations picked from Google Maps. Each review is a JSON document on IPFS whose CID, rating and timestamp are written to a Solana (Anchor) program; MySQL holds users and organization metadata. Formerly "AntiCor".

## Layout

- `programs/starstone/`: the Anchor 1.2.2 program (`Anchor.toml` and the Cargo workspace are at the repo root). The devnet program ID is `9uhrARiH4dD8xjqhZKMLBtppcrqNvQ5Qgv1VdUoda7Fy`. Its keypair is in `target/deploy/` (git-ignored; back it up).
  - `src/lib.rs`: `initialize` (the upgrade authority records the `admin`), `set_admin`, `create_organization`, `create_user`, `create_review`. All writes require the `Config.admin` signer. Reviews are never modified or deleted.
  - **One current review per person per organization:** a `UserOrg` account (seeds `user_org`, user PDA, org PDA) holds the person's `latest_review` and `last_review_at`. `create_review` refuses another review of the same org within `REVIEW_COOLDOWN_SECS` (30 days, error `ReviewTooSoon` = 6005). After that, the new review becomes their current one. Earlier reviews stay on-chain and visible but don't count in the rating.
  - `tests/starstone.rs`: LiteSVM integration tests against the built `.so`.
- `backend/`: Express 5 (ESM, `"type": "module"`), Node ≥22.
  - `app.js` builds the app (no `listen`); `bin/www.js` starts the server and handles SIGTERM. Tests import `app.js` directly.
  - `config/env.js`: **all config goes through here**, validated with zod at startup (fail-fast, with a list of bad or missing vars). Don't read `process.env` elsewhere.
  - `config/db.js` (`mysql2/promise` pool, `query()` helper), `config/twilio.js`, `config/solana/main.js` (`@anchor-lang/core`): all lazily initialized on first use.
  - `config/redis.js`: node-redis client (Upstash in prod) plus `kv` (get/set with TTL/NX, sets), with a per-process memory fallback when `REDIS_URL` is unset. Calls fail within ~2s with `RedisUnavailableError` (503) instead of hanging.
  - `config/solana/idl.json`: a copy of `target/idl/starstone.json`. The program address comes from it.
  - `routes/`: `auth.js` (Google OAuth, phone OTP via Twilio Verify, `/auth/check`, `POST /auth/logout`), `review.js` (`/review/check` (text check before uploads), `/review/uploads`, `/review/add` with an `Idempotency-Key` header, `/review/eligibility/:id`, `/review/byuser`, `/review/byorg/:id`; lists take `?limit=&before=` and return `{reviews, nextBefore}`; default page size 10, max 50), `org.js` (`/org/search`, `/org/nearby?lat&lng&radiusKm`, `/org/:id`), `profile.js` (`/profile/me`, `PUT /profile/username`, public `/profile/:address` with paged reviews). Plus `GET /health`.
  - `services/`: `userService`, `orgService` (Places API (New) lookups), `reviewService` (media ownership checks, builds/reads review documents, 10-min list cache, response shaping), `chainService` (**all** Solana access), `ipfsService` (**all** IPFS access: CID compute/verify, verified multi-gateway reads, Pinata + Filebase writes, signed upload links, media backup via Filebase pin-by-CID, repair queue), `chainId` (HMAC pseudonyms for on-chain IDs), `verifyPhoneService`, `moderationService` (content checks before posting: personal details always; Google moderateText / Vision SafeSearch / random video frames via ffmpeg when `MODERATION_*=google`; fails closed).
  - `middleware/`: `auth.js` (httpOnly JWT cookie session: `loadUser`, `requireUser`), `passport.js` (Google only), `rateLimits.js` (Redis-backed; `failClosed` for OTP/review/upload limits), `errors.js` (`validate(schema)`, `requireJson` CSRF guard, JSON error handler).
  - `lib/validation.js`: zod schemas for every request body/param, media rules (`MEDIA_RULES`: types and size caps), and the IPFS review document (`starstone.review/1`).
  - `lib/idempotency.js`: `onceForKey()` runs a write at most once per user + `Idempotency-Key` (Redis, fails closed).
  - `scripts/init-program.js`: one-time `initialize` after deploying the program (idempotent).
  - `scripts/recompute-ratings.js`: rebuilds `Organization.ratingSum/ratingCount` from the chain (current reviews only). Safe to run any time.
  - `schema/migrations/`: SQL for databases created before a schema change (fresh databases use `reviewsystem.sql`).
  - `schema/reviewsystem.sql`: MySQL schema (`users` incl. optional `username` + its `authorAddress`, `Organization`), auto-applied by Docker Compose.
  - `test/`: `node:test` + supertest; no DB or network needed. `redis.test.js` also runs against a real Redis when `TEST_REDIS_URL` is set.
- `frontend/`: Vite 8, React 19, react-router 7, react-toastify, react-phone-number-input; plain CSS (no UI kit). Design "D": map-first, dark slab header, Space Grotesk + Public Sans, teal accent; the Chiseled star logo.
  - `src/App.jsx`: routes `/`, `/place/:id` and `/place/:id/review` (inside `MapLayout`, so the map stays mounted and only the right panel changes), `/login`, `/addphone` (the backend's Google redirect targets), `/me`, `/u/:address` (public profile). Sign-in, write-review, my-reviews and profiles are lazy-loaded.
  - `src/pages/`: `Home` (map + places in view), `Place` (org, rating, paged reviews, write/update button), `WriteReview` (rating, text, uploads; "Update your review" state from `/review/eligibility`), `SignIn` (phone OTP + Google; `mode="addPhone"`), `MyReviews` (+ `ProfileCard`: username setting), `Profile` (public), `NotFound`.
  - `src/components/`: `MapLayout` (map + `<Outlet>`; panels reach the map via `useOutletContext()`: `setFocus`, `nearby`, `selection`), `MapPanel` (Google map; rating chips as `AdvancedMarkerElement`s from `/org/nearby` that carry the place name and hide Google's label under them (vector maps only); names from zoom 16 or on hover; locate button as a map control + "you are here" dot; `SearchBox` (our own combobox over `AutocompleteSuggestion`, biased to the map, one session token per search); POI clicks; collapsible trust card), `ReviewCard` ("Recorded on-chain", "View proof" → Solana Explorer, earlier reviews folded), `Lightbox` (photo and video viewer, `<dialog>`, caption under the media), `Uploader`, `Stars`, `Logo`, `TopBar` (on phones the links fold into `MenuButton` → `NavDrawer`; next to the map the menu button sits in the map's top row).
  - `src/lib/`: `api.js` (all backend calls, `uploadMedia` via signed links with progress, idempotency keys), `session.jsx` (`useAuth()` from `/auth/check`), `maps.js` (js-api-loader `importLibrary`), `media.js` (`MEDIA` mirror), `prepareMedia.js` (image re-encode, video length), `next.js` (same-site `?next=` redirects, kept across the Google round trip), `reviews.js` (`groupReviews` for a place's list, `groupByPlace` for My reviews), `useFallbackUrl.js` (media tries each gateway URL in turn), `identity.js` (pseudonym like "Teal Falcon 42" and generated avatar from an author address).
  - `src/test/`: Vitest + Testing Library (`npm test`); `media.test.js` checks the `MEDIA` mirror against the backend.
  - `public/`: icons, `manifest.webmanifest`, `og-image.png`, `_redirects` (Cloudflare Pages SPA fallback). `public/flags/` (phone-number flags) is copied from `country-flag-icons` by `scripts/copy-flags.js` before dev/build (git-ignored).
  - Dev: the app calls `/api/…` and Vite proxies it to the backend (`BACKEND_PROXY_TARGET`, default `http://localhost:5000`), so the session cookie is first-party. `npm run dev:lan` serves on the LAN for phone testing (add `http://<LAN IP>:3000/*` to the Maps browser key; phone OTP only, since Google sign-in and geolocation need localhost/https).
- `docker-compose.yml`: local MySQL 8.4 on **127.0.0.1:3307** and Redis on **127.0.0.1:6380** (a system MySQL/Redis already use 3306/6379).

## Data flow

1. User selects a place on the map → `POST /org/search {place_id}` → backend returns the org from MySQL, or (signed in with a verified phone) fetches Place Details (Places API (New)) and inserts it. `chainID` and `chainAddress` (the org PDA) are stored.
2. Login: phone OTP (Twilio Verify) or Google OAuth → backend sets an **httpOnly** `jwt` cookie (HS256, `JWT_EXPIRES_IN_DAYS`). The frontend learns who is signed in from `GET /auth/check`. Google users must verify a phone (`/addphone`) before they can review (`requireUser()` → 403 otherwise).
3. Add review: the browser first resizes/re-encodes images (longest edge 2048 px; this also strips EXIF/GPS metadata, `frontend/src/lib/prepareMedia.js`) and checks video length (≤60 s). It then asks `POST /review/uploads {files: [{mimeType, size}]}` for one signed Pinata link per file (signed for the kind's family, e.g. `audio/*`, because Pinata checks the type it detects from the contents; 10 min), uploads each file straight to Pinata with progress, then sends `POST /review/add {org, rating, text, images/videos/audios: [{cid, caption}]}` with an `Idempotency-Key` header. The server checks every media CID is in **our** Pinata account with the right type and size, builds a `starstone.review/1` document, computes its CIDv1 (raw, sha256) and stores it with Pinata **and** Filebase (as a one-block CAR, same CID). One provider succeeding is enough; failures go to the Redis retry queue `ipfs:replicate`. Before any of that, `moderationService.checkText` checks the text and captions (and, once the media is confirmed ours, `checkMedia` the photos and video frames; 422 with what to change), and `chainService.reviewEligibility` checks the one-review rule and refuses with a dated 409 ("You can post an updated review from …"). Then `chainService.createReview(rating, documentCid)`, then `orgService.applyRating` updates the org's totals (it swaps out the person's previous current rating if they had one). Media backup asks Filebase to pin each media CID (IPFS Pinning Service API; Filebase fetches it from the network, so no media bytes pass through the server). That needs a paid Filebase plan, so it's **off** unless `MEDIA_BACKUP=filebase-pin`; until then media lives on Pinata only. Missing copies go to the `ipfs:replicate` repair queue (`doc:<provider>:<cid>` / `media:filebase:<cid>`), worked by one runner at a time (process flag + Redis lock). Org and user accounts are created on-chain lazily at the first review. The server wallet (= `Config.admin`) pays for and signs every transaction.
4. Read reviews: `fetchMultiple` over PDAs `review/<org PDA>/<u64 LE index>` or `user_review/<user PDA>/<u64 LE index>`, newest first, then each document is fetched from the gateways in order (`config.ipfsGateways`: Pinata, Filebase, extras) and **checked against its CID**, so a tampered response is skipped; it's schema-validated too. A missing or unverifiable one marks that review `contentUnavailable`. Verified documents are cached in Redis by CID for 30 days (content-addressed, so they can't change; only verified bytes are cached, and posting pre-warms the cache). List pages are cached for 10 min under a per-org/per-user version number (`cache:ver:*`) that every post bumps, so all pages of a list go stale together (older pages' `current` flags change when their author posts an update). Media come with `urls` (all gateways) for fallback. Each review has `author` (the reviewer's pseudonymous user PDA; the frontend derives a pseudonym and avatar from it), `authorName` (their username, if they set one; added after the list cache so changes show at once) and `current` (false = replaced by the same person's newer review; not counted). Org rows carry `ratingAverage` and `ratingCount` (current reviews only). `reviewID` = the review's on-chain address; `time` = on-chain `created_at` (cluster clock).
- On-chain IDs: `HMAC-SHA256(CHAIN_ID_SECRET, "<user|org>:<id>")`, truncated to 24 bytes, base64url = 32 chars (the max PDA seed length). It's one-way: user reviews map back to orgs via `Organization.chainAddress`. **Changing `CHAIN_ID_SECRET` orphans all on-chain data.**

## Running locally

```bash
docker compose up -d db redis                 # MySQL 127.0.0.1:3307 (schema auto-applied), Redis 127.0.0.1:6380
cd backend && npm install && npm run dev      # port 5000; needs backend/.env (see .env.example)
cd backend && npm test                        # no DB/network needed; add TEST_REDIS_URL=redis://127.0.0.1:6380 for the Redis tests
cd frontend && npm install && npm run dev      # port 3000; needs frontend/.env (see .env.example):
#   VITE_BACKEND_URL=/api/ (dev proxy), VITE_GOOGLE_MAPS_API_KEY, VITE_GOOGLE_MAP_ID (vector map for the rating chips)
cd frontend && npm test && npm run build      # Vitest; build output in frontend/dist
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

Toolchain: Node 24 via nvm for the backend and frontend (non-interactive shells need `source ~/.nvm/nvm.sh`; the system Node 16 in `/usr/local/bin` is too old for Vite). Rust 1.100, Agave 4.1.2, Anchor 1.2.2 via avm (Anchor 0.25 is still installed in avm, unused). Docker 28. A system MySQL also listens on 3306. **Don't write test data to the devnet program** (it's permanent); use the local validator.

## Conventions

- Backend: ESM imports with explicit `.js` extensions; async/await everywhere (Express 5 forwards rejected promises to the error handler, so no try/catch boilerplate in routes); throw `http-errors` (`createError(404, "...")`) for user-facing errors; validate input with `validate(schema)` from `middleware/errors.js`; all errors respond as JSON `{status: "error", message}`.
- Errors created with `createError()` are shown to users as-is (5xx included), so write them for users; other errors become a generic message.
- Anything that spends money (SMS, on-chain writes, uploads, content checks) fails **closed** when Redis is down; everything else fails open. Content checks that are switched on also fail closed when their provider is down (a review can't be taken back).
- Media limits (types and aliases, sizes: images 10 MB after compression, video 30 MB / 60 s, audio 10 MB) live in `backend/lib/validation.js` `MEDIA_RULES` and are mirrored in `frontend/src/lib/media.js` `MEDIA`. Keep them in sync (`frontend/src/test/media.test.js` fails otherwise).
- `POST /review/add` sends a `Server-Timing` header (`media`, `ipfs`, `accounts`, `chain` phases) to diagnose slow posts in devtools.
- Some messages are matched exactly by the frontend ("Wrong OTP", "Phone number exists."; `POST /org/search` 404 means "nobody has looked this place up yet"). Change both together.
- Program: every new write instruction must check `Config.admin` (`has_one = admin`). Never add instructions that modify or close reviews. Account sizes use `#[derive(InitSpace)]`.
- Frontend: function components + hooks; one stylesheet with design tokens (`src/styles/app.css`; light tokens on `:root`, dark on `:root[data-theme="dark"]`; use tokens, never raw colours, in CSS and JSX: SVGs take `style={{ fill/stroke: "var(--…)" }}` because presentation attributes can't read CSS variables); theme from `src/lib/theme.jsx` (`useTheme()`; light / dark / device, applied before first paint by a script in `index.html`; the map is recreated with Google's `colorScheme` when it changes); toasts for user feedback; all backend calls through `src/lib/api.js`. User-facing copy says "Recorded on-chain" (not "verified") and "any place".
- `.env` files are git-ignored. Never commit secrets. `VITE_*` values are bundled into the public JS, so they are **not** secret.

- **Public profiles:** a profile is keyed by the author address that's already public on every review, so it reveals nothing new. Usernames are optional, moderated like review text, and can't contain words that pose as Starstone or an official account. No profile photos (privacy and moderation): avatars are generated.

## Known issues (remove entries as they are fixed)

- `@anchor-lang/core` 1.2.2 constructs `SendTransactionError` with an outdated signature, so failed sends surface as "Unknown action 'undefined'" without logs. `chainService.createReview` works around this by checking whether the target slot was taken.
- `backend/package.json` `overrides` force patched `toml`, `uuid` and `stream-json` under `@anchor-lang/core`. Re-check them when upgrading Anchor.
- The upgrade authority and the admin are currently the same hot wallet. Before mainnet: move the upgrade authority to a cold key or multisig (or make the program immutable), and keep only the admin key on the server.
- The old devnet program `Cfzj3oJn8E5vdmEThrb1s8c7M5FE6m9fRnNky8i98TZb` is abandoned (it accepts any signer). It's left deployed.
- Google OAuth has no `state` parameter (no sessions), so login CSRF is possible.
- Paid content checks are off until the Cloud Natural Language / Cloud Vision APIs are enabled on the key (`MODERATION_TEXT/IMAGES/VIDEOS=google`). Video checks need ffmpeg in the server image (add to the Dockerfile in the deploy PR).
- Media is stored on Pinata only until a paid Filebase plan enables `MEDIA_BACKUP=filebase-pin` (pin-by-CID). Review documents are always on both providers.
- The repair queue only runs at startup. A scheduled job (Cloud Run Job / Scheduler) that runs `processReplicationQueue()` and reconciles on-chain CIDs against both providers is planned for the deploy PR.
- Reviews posted before the one-review rule (upgraded 5 Dec 2026) have no `UserOrg` record. `reviewEligibility` finds them by scanning the author's reviews and treats them as current (no cooldown), so the author's next review of that org is accepted immediately, replaces it in the totals, and starts the cooldown.
- `REVIEW_COOLDOWN_SECS` is mirrored in `backend/services/chainService.js` to pre-check eligibility; keep it equal to the program's constant (a test checks the value).
- Local Docker MySQL needs `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (mysql2 3.26 refuses MySQL 8's caching_sha2 key exchange without TLS). Production uses `DB_SSL=true` and refuses that flag.
