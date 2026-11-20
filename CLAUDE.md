# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

LineUp is an Expo SDK 58 app (iOS, Android, web) for football at Dhaka turfs. It has a Supabase backend, Expo Router API routes for payments and drinks machines, and ESP32-S3 firmware for the drinks machine (`firmware/lineup-vend`). The project uses npm (`package-lock.json`), not bun.

## Commands

```bash
npm run check          # everything CI runs: typecheck, lint, test:db, test:iot, test:firmware
npm run typecheck      # tsc --noEmit
npm run lint           # expo lint
npm run test:db        # applies supabase/migrations + seed.sql in in-memory PGlite, checks RLS/money rules per role
npm run test:iot       # vend protocol end to end: src/server/iot.ts signing vs. a firmware-rule machine
npm run test:firmware  # compiles firmware/lineup-vend/src/protocol.cpp natively (needs sh + a C++17 compiler; on Windows use Git Bash)
npm run seed:sql       # regenerates supabase/seed.sql from src/data/seed.ts
npm run machine:sim    # pretend drinks machine (vm-kala) polling http://localhost:8081; pass another id after `--`
```

There is no test framework. Each suite is a plain Node script with an `ok(name, cond)` assertion helper and no filtering. To run "one test", run its suite. `scripts/ts-hooks.mjs` lets Node import the app's `.ts` files directly (it resolves `@/` and extensionless imports). Use it for any new Node script that imports from `src/`.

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

`web.output` is `"server"`, so `src/app/api/**/+api.ts` files are API routes (deployed on EAS Hosting). Server-only code lives in `src/server/` and is never imported by screens:
- `supabase.ts`: `asUser(request)` (the caller's bearer token, so RLS applies) vs. `asServer()` (secret key, bypasses RLS, used only to settle confirmed payments).
- `eps.ts`: the EPS payment gateway. `iot.ts`: HMAC signing for machines.

Server env vars must never have the `EXPO_PUBLIC_` prefix (see `.env.example`). `.env.example` mentions `/api/calendar/sync` and `/api/jobs/*`. Those routes don't exist yet.

## Database

`supabase/migrations/*.sql` is the schema. RLS and `security definer` functions enforce all permissions and money rules, and functions raise human-readable errors that the app shows as-is (`problem()` in `client.ts`). Any migration change must keep `npm run test:db` green. Add checks there for new rules. `supabase/seed.sql` is **generated** (regex-parsed from `src/data/seed.ts`), so edit `seed.ts` and run `npm run seed:sql`.

## Drinks machine (vend protocol)

`src/iot/protocol.ts` is the single spec. It has no imports on purpose, and `firmware/lineup-vend/src/protocol.cpp` mirrors it line for line. Commands are HMAC-SHA256 signed by the server per machine and bound to a machine-chosen nonce. Events are signed back by the machine. The same frames travel over HTTPS (the machine polls `/api/iot/poll`) or over BLE through the phone. Test vectors are shared across `scripts/iot.test.mjs`, the firmware's `selfTest()`, `test/native/test_protocol.cpp`, and dev keys in `seed.sql` (`sha256("lineup-dev:<id>")`). A protocol change has to update all of them, then pass both `test:iot` and `test:firmware`.

## Platform-split modules

Files named `*.native.ts(x)` are used on iOS/Android, and the plain `*.ts(x)` sibling on web: `iot/ble`, `iot/notify`, `backend/storage` (`.web.ts`), `theme/tiltFeed`. BLE (`react-native-ble-plx`) needs a development build, not Expo Go. Native config goes through `app.json` and `plugins/with-wallet-apps.js`.

## Design and copy

Follow `DESIGN.md` ("Floodlit"). Colors, gradients and type come from `src/theme/tokens.ts`. Key rules that show up in code review:
- one volt primary action per screen;
- say "turf", never "pitch", in UI copy;
- status is always words, with color backing it up;
- points are always labelled as points (worth ৳1 each);
- wallet brand colors appear only on their own pay chips;
- motion respects `useReducedMotion`.

User-facing text is plain and actionable.

## Status

The live backend, EPS payments and firmware are written and tested in isolation but not yet run end to end (see `README.md`). `docs/DEMO.md` covers running against local Supabase (`npx supabase start && npx supabase db reset`, OTP `123456`, `LINEUP_DEV_SETTLE=1`). `docs/LAUNCH.md` is the store checklist.
