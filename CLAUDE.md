# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

LineUp is an Expo SDK 58 app (iOS, Android, web) for football at Dhaka turfs. It has a backend (an Express API server in front of Supabase), and ESP32-S3 firmware for the drinks machine (`firmware/lineup-vend`). The project uses npm, with **isolated per-project installs** — each project has its own `node_modules`/`package-lock.json`, there is **no root `node_modules`**, and local packages are linked with `file:` deps. See [docs/MONOREPO.md](docs/MONOREPO.md).

## Repository layout (monorepo)

```
apps/mobile/   the Expo app — everything the doc below calls `src/…` lives here
apps/web/      Next.js (scaffold only this week)
backend/       the backend: Express API server (backend/src) + Supabase (backend/supabase)
firmware/      ESP32-S3 drinks machine
docs/          architecture, roadmap, auth, conventions, handoff, launch, design
scripts/       install-all.mjs
```

Install: **`npm run install:all`** (installs every project, leaves first). One project: `cd <project> && npm install` — never `npm install --prefix <project>` from root (it injects a spurious root dep). Root scripts delegate with `npm run <script> --prefix <project>`; they don't fan out through a task runner.

## Commands (run from the repo root)

```bash
npm run check          # everything CI runs: typecheck, lint, test:db, test:iot, test:api, test:firmware
npm run typecheck      # tsc --noEmit in backend and apps/mobile
npm run lint           # expo lint (apps/mobile)
npm run test:db        # applies backend/supabase/migrations + seed.sql in PGlite, checks RLS/money rules per role
npm run test:iot       # vend protocol end to end: backend/src/modules/iot signing vs. a firmware-rule machine (+ spec drift check)
npm run test:api       # backend Express server tests (node --test)
npm run smoke:hosted -- --yes  # every live path against the Supabase project in backend/.env (makes, then removes, test accounts); not in CI
npm run jobs -- --yes [tick|refunds|reconcile|payouts]  # run the scheduled jobs once against backend/.env's project; --status only looks; not in CI
npm run sandbox:gateways -- --yes  # real SSLCommerz/bKash sandbox calls with the keys in backend/.env; add --pay to pay in a browser; not in CI
npm run bench:db       # the world's hot queries under RLS at a year's scale (PGlite, EXPLAIN ANALYZE); fails on a whole-table read; not in CI
npm run test:firmware  # compiles firmware/lineup-vend/src/protocol.cpp natively (needs sh + a C++17 compiler; on Windows use Git Bash)
npm run seed:sql       # regenerates backend/supabase/seed.sql from apps/mobile/src/data/seed.ts
npm run machine:sim    # pretend drinks machine (vm-kala) polling the backend at http://localhost:8080; pass another id after `--`
```

There is no test framework. Each suite is a plain Node script with an `ok(name, cond)` assertion helper and no filtering (the backend Express tests use `node:test`). To run "one test", run its suite. Backend Node scripts import `.ts` directly with `node --import tsx`.

Firmware build (CI only, needs PlatformIO): `pio run -d firmware/lineup-vend -e esp32s3`.

## Two modes: offline demo vs. live backend

Everything hinges on `backendEnabled` in `src/backend/client.ts`, which is true only when `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are both set.

- **Demo (no env):** the Zustand store in `src/store/useLineUp.ts` starts from `src/data/seed.ts`, implements every action locally, and persists to AsyncStorage (`name: 'lineup'`, `version` + `migrate: () => ({})`, so bumping the version wipes saved demo state). Any phone number and any 6-digit code signs in. Realtime is `src/realtime/mock.ts` (a simulated city), and the vending radio is `src/iot/demoRadio.ts`.
- **Live:** `installBackend()` in `src/backend/sync.ts` runs before first render (imported by `BackendBridge`). It blanks the store, limits persistence to `themePref`, and **replaces the store's actions in place** with versions that write to Supabase (tables or RPCs), then reload on failure. `BackendBridge` follows Supabase auth and calls `loadAll` (`src/backend/load.ts`) to fill the store. `src/backend/map.ts` converts DB rows into app types. Realtime is `src/realtime/supabase.ts` (`postgres_changes` on one channel).

Screens only ever call store actions. When you add or change an action, implement it in **both** places: the demo version in `useLineUp.ts` and the live override in `sync.ts`. Records created on the phone keep a local id. `sync.ts` keeps a local↔server id alias map (`serverId`/`phoneId`), so screens can navigate to them before the server answers.

The realtime transport is abstracted behind `RealtimeClient` and the `RealtimeEvent` union (`src/realtime/client.ts`). `src/realtime/index.ts` picks the mock or the Supabase implementation.

## Routing and roles

`src/app/_layout.tsx` gates the whole app with `Stack.Protected` on three things: signed in, onboarded, and `session.role` (`player` | `owner` | `referee`). Each role has its own home: `(player)` tabs, `owner/`, and `referee/`. `StageRedirect` sends you home whenever the stage changes. A new screen must also be registered under the right guard there. Typed routes and the React Compiler are on (`app.json` → `experiments`).

## Server side

The backend is an **Express 5 API server** in `backend/src` (modular `modules/<name>/{routes,controller,service,schema}`, run with `tsx`), in front of Supabase. It verifies the Supabase JWT locally against the project's JWKS (`src/lib/jwt.ts`; `requireUserStrict` asks Supabase Auth, for sign-out and account changes) and keeps authz/money in the tested SQL functions (RLS retained). Rate limits count per verified person, per phone/email for sign-ins, and per IP only as a flood ceiling (carrier NAT). See [backend/AGENTS.md](backend/AGENTS.md). Shared server infra:
- `backend/src/lib/supabase.ts`: `clientForToken(token)` (the caller's token, so RLS applies) vs. `asServer()` (secret key, bypasses RLS, used only to settle confirmed payments).
- Payments: three gateways, one module (`backend/src/modules/payments`, `/api/payments/*`, see `backend/MODULES.md`). `backend/src/lib/sslcommerz.ts` (hosted checkout; settles only after a status check by `tran_id`), `backend/src/lib/bkash.ts` (bKash's tokenized checkout; token shared in `gateway_tokens`; settles on execute/query `Completed`), `backend/src/lib/banglaqr.ts` (QR encoder plus the signed acquirer notification `POST /api/payments/banglaqr/notify`). `settle_payment(..., via)` refuses a confirmation from the wrong gateway.

Modules: `auth` (Supabase Auth sign-in for phone/email/Google/Apple, refresh, sign-out, me, onboarding, identity linking; see `docs/AUTH.md`), `payments` (SSLCommerz, bKash, Bangla QR), `iot` (drinks machines: poll, vend, command, relay, order status/cancel, dev-settle), `jobs` (scheduled work for a scheduler holding `CRON_SECRET`: `tick`, `refunds`, `reconcile`, `payouts`; last runs in `GET /api/jobs`), and the app's data: `world` (`GET /api/world`, the read model: every row the caller can see in one call), `identity`, `turfs`, `matchmaking`, `games`, `shop`, `wallet`. Shared plumbing for the data modules is `backend/src/lib/http.ts` (`handle()` validates and runs as the caller; `dbError()` keeps a SQL function's own message). Route tables are at the top of each `*.routes.ts` and in `backend/MODULES.md`. Relative imports in `backend/src` end in `.js` (NodeNext): Vercel runs the files compiled one by one, unbundled, and Node won't resolve an import without its extension. Deploying and scheduling the jobs: `backend/AGENTS.md`. The app reaches all of it at `EXPO_PUBLIC_API_BASE` (in development, the dev server's host on port 8080).

**All app data goes through the backend.** Sign-in goes through `/api/auth` (from `apps/mobile/src/auth`). In live mode `load.ts` makes one `GET /api/world` call and maps the rows (`map.ts`); every `sync.ts` override, `realtime.publish()` and screen write calls `api()` (`src/backend/api.ts`). Photos upload straight to storage at a one-time URL from `POST /api/identity/uploads`. The app still uses supabase-js for exactly two things: holding the sign-in session (`setSession`, plus its own token refresh) and the realtime subscription (signals only; what changed is then fetched through the API). See ARCHITECTURE ADR #8. `npm run smoke:hosted -- --yes` runs the whole live path against the Supabase project in `backend/.env` with throwaway accounts and removes them after. Server env vars must never have the `EXPO_PUBLIC_` prefix.

## Database

`backend/supabase/migrations/*.sql` is the schema. RLS and `security definer` functions enforce all permissions and money rules, and functions raise human-readable errors shown as-is. Any migration change must keep `npm run test:db` green (312 rules today, including that every foreign key has an index). Add checks there for new rules. `backend/supabase/seed.sql` is **generated** (regex-parsed from `apps/mobile/src/data/seed.ts`), so edit `seed.ts` and run `npm run seed:sql`.

## Drinks machine (vend protocol)

`apps/mobile/src/iot/protocol.ts` is the single spec. It has no imports on purpose; `firmware/lineup-vend/src/protocol.cpp` mirrors it line for line, and the backend keeps a byte-identical copy at `backend/src/lib/iot/protocol.ts` (`test:iot` fails if they drift). Commands are HMAC-SHA256 signed by the server per machine and bound to a machine-chosen nonce. Events are signed back by the machine. The same frames travel over HTTPS (the machine polls `/api/iot/poll`) or over BLE through the phone. Test vectors are shared across `backend/tests/iot.test.mjs`, the firmware's `selfTest()`, `test/native/test_protocol.cpp`, and dev keys in `seed.sql` (`sha256("lineup-dev:<id>")`). A protocol change has to update all of them, then pass both `test:iot` and `test:firmware`.

## Platform-split modules

Files named `*.native.ts(x)` are used on iOS/Android, and the plain `*.ts(x)` sibling on web: `iot/ble`, `iot/notify`, `backend/storage` (`.web.ts`), `theme/tiltFeed`. BLE (`react-native-ble-plx`) needs a development build, not Expo Go. Native config goes through `app.json` and `plugins/with-wallet-apps.js`.

## Design and copy

Follow [docs/DESIGN.md](docs/DESIGN.md) ("Floodlit"). Colors, gradients and type come from the app's own `src/theme/` (`floodlit.ts` holds the platform-neutral tokens; `tokens.ts` adds scheme-aware accessors and RN helpers). Key rules that show up in code review:
- one volt primary action per screen;
- say "turf", never "pitch", in UI copy;
- status is always words, with color backing it up;
- points are always labelled as points (worth ৳1 each);
- wallet brand colors appear only on their own pay chips;
- motion respects `useReducedMotion`.

User-facing text is plain and actionable.

## Status

The live backend runs end to end against hosted Supabase through the API (`smoke:hosted`), including top-ups and a full vend; SSLCommerz and bKash are in test mode until their credentials are set, Bangla QR needs an acquirer, the API server isn't deployed yet (and its jobs aren't scheduled), and the firmware hasn't run on hardware (see `README.md`). Feature by feature: `docs/FEATURES.md`. `docs/DEMO.md` covers running against local Supabase (`npx supabase start && npx supabase db reset`, OTP `123456`, `LINEUP_DEV_SETTLE=1`). `docs/LAUNCH.md` is the store checklist.
