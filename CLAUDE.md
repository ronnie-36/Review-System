# CLAUDE.md

Decentralized review system: users review real-world organizations (picked from Google Maps). Review content goes to IPFS; the IPFS CIDs are written to a Solana (Anchor) program; MySQL holds users and organization metadata.

## Layout

- `backend/` — Express 4 (ESM, `"type": "module"`), Node. Entry: `app.js` (calls `app.listen` itself; `bin/www.js` also listens — see Known issues).
  - `routes/` — `auth.js` (Google OAuth, phone OTP via Twilio Verify, `/auth/check`, `/auth/logout`), `review.js` (`/review/add`, `/review/byuser`, `/review/byorg/:id`), `org.js` (`/org/search` → looks up / creates an org from a Google `place_id`), `index.js` (legacy handlebars pages, mostly unused by the React app).
  - `services/` — DB access via callback-style `mysql2` pool wrapped in Promises; `reviewService.js` / `orgService.js` / `registerService.js` also talk to Solana.
  - `config/solana/` — `lib.rs` (the Anchor program source, kept here only for reference — there is no Anchor workspace in the repo), `idl.json` (IDL used by the backend), `main.js` (provider from `ANCHOR_PROVIDER_URL` + `ANCHOR_WALLET`).
  - `middleware/` — passport strategies (JWT read from the `jwt` cookie, Google, anonymous) and `ensureLoggedIn`/`optionalJwtAuth` helpers.
  - `schema/reviewsystem.sql` — MySQL schema (`users`, `Organization`, `review`, `multimedia`; the last two are legacy — reviews now live on-chain).
  - `views/`, `public/` — legacy server-rendered UI from before the React frontend; not used by the current flow.
- `frontend/` — Create React App (react-scripts 5), React 18, reactstrap/Bootstrap 5, react-router 6, react-toastify.
  - `src/pages/` — `Home` (map search), `Login`, `AddPhone`, `OrgView` (org details + reviews + add review), `UserDetails` (my reviews).
  - `src/apiHelpers/` — fetch wrappers for the backend; `review.js` also uploads to IPFS **directly from the browser** (Infura client).
  - `src/components/js/OrgSearch.js`, `src/pages/js/orgMap.js` — Google Maps JS / Places setup (imperative, outside React).

## Data flow

1. User selects a place on the map → `POST /org/search {place_id}` → backend returns the org from MySQL, or (if logged in) fetches Google Place Details, inserts the org, and calls `createOrganization` on-chain.
2. Login: phone OTP (Twilio Verify) or Google OAuth → backend sets a `jwt` cookie (1h). Google users must add a phone (`/addphone`) before they count as logged in. The user's on-chain account is created when the phone is verified.
3. Add review: the browser uploads text/media/captions to IPFS → sends CIDs to `POST /review/add` → backend signs `createReview` with the server wallet (the server pays for and signs every transaction; users don't sign anything).
4. Read reviews: backend iterates PDAs `review/<org PDA>/<i>` or `user_review/<user PDA>/<i>`, fetches the accounts, then fetches the text/captions from the IPFS gateway.
- Org/user IDs are nanoids, "encrypted" with Blowfish-ECB (`services/encryptionService.js`) before being used as PDA seeds / stored on-chain.

## Running locally

```bash
# backend (needs backend/.env, see backend/.env.example; also ENCRYPTION_KEY, which is not in the example)
cd backend && npm install && npm run dev      # nodemon app.js, port 5000
# frontend (needs frontend/.env: REACT_APP_BACKEND_URL (trailing slash), REACT_APP_GOOGLE_MAP_API_KEY,
#           REACT_APP_PROJECT_ID, REACT_APP_API_KEY_SECRET, REACT_APP_IPFS_URL)
cd frontend && npm install && npm start       # port 3000
# DB
mysql < backend/schema/reviewsystem.sql
```

There are no tests yet (`mocha` is configured in the backend but there is no `test/` dir).

Installed toolchain on this machine (as of 2026-12): node 16.18, solana-cli 1.13.5, anchor-cli 0.25.0, rustc 1.62.1, MySQL 8.0, Docker 28. All of these are old; upgrading them is part of the revival work.

## Conventions

- Backend: ESM imports with explicit `.js` extensions; services return Promises; routes call services.
- Frontend: function components + hooks, plain CSS files per page/component in `css/` subfolders, toasts for user feedback.
- `.env` files are git-ignored. Never commit secrets. `REACT_APP_*` values are bundled into the public JS, so they are **not** secret.

## Known issues (Dec 2026 audit; remove entries as they are fixed)

- `app.js` calls `app.listen` and `bin/www.js` creates a second server on the same port → `npm start` fails with EADDRINUSE (`npm run dev` works).
- `throw` inside mysql callbacks, and Twilio promises without `.catch`, cause unhandled errors that crash the process; async routes in `review.js` have no try/catch.
- `/review/multimedia` calls `reviewService.getSignedURL`, which doesn't exist.
- The on-chain review PDA seed uses `review_count as u8` (wraps after 256 reviews), while JS uses `BN.toArrayLike(Buffer)` (variable length) → they disagree once the count reaches 256.
- `lib.rs` access-control syntax `#[account(mut), address = ...]` is not valid Anchor, so the last commit's program source probably doesn't compile; the hard-coded admin key differs from the backend wallet.
- Blowfish-ECB is a legacy cipher and is not available in Node 17+ (OpenSSL 3) unless the legacy provider is enabled.
- Infura IPFS credentials are shipped in the frontend bundle.
- The JWT cookie is not `httpOnly`/`secure`/`sameSite` (the frontend reads it with `js-cookie`).
- `/auth/phone` has no rate limiting (SMS/WhatsApp cost abuse).
- `/review/add` has no server-side validation (rating range, media count, CID format, org existence).
