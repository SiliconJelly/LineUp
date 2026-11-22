# LineUp architecture

The system design every app, backend and web change is measured against. Read this before adding a module, a table, or a client. Decisions here were made deliberately (see [Decisions](#decisions)); change them in a PR that updates this file, not in passing.

## What we're building

One product, three surfaces, one backend:

- **Mobile app** (`apps/mobile`) — Expo SDK 58, iOS + Android + web-preview. The flagship; football at Dhaka turfs.
- **Web** (`apps/web`) — Next.js (App Router). Built **last**. Marketing + owner console + turf registration pages.
- **Backend** (`backend`) — the backend, in one folder: an **Express 5 API server** (`backend/src`, modular services) that the apps call, in front of the **Supabase data layer** (`backend/supabase`: Postgres + RLS + Auth + Storage + Realtime). The server verifies the Supabase JWT and keeps authz/money in the tested SQL functions — Supabase + `test:db` stay the source of truth (ADR #6).

All three talk to **one Supabase project per environment** (dev / staging / prod). Clients never hold the service key and never reach the database except through the shared SDK.

```
   apps/mobile (Expo)          apps/web (Next.js)
          │                           │
          └──────────┬────────────────┘
                     ▼
            packages/sdk  ──────────────┐  typed data-access layer
            (supabase-js wrapper)       │  the ONLY way clients read/write
                     │                  │
                     ▼                  ▼
   ┌───────────────────────────────────────────────┐
   │                 Supabase project                │
   │  Auth (phone/email/OAuth)   Storage (kyc, cards)│
   │  Postgres + RLS             Realtime            │
   │  SQL functions (security definer)               │
   │  Edge Functions: payments · iot · jobs · hooks  │
   └───────────────────────────────────────────────┘
                     ▲
   service_role key ─┘  ONLY inside Edge Functions / server routes, never shipped
```

## Why Supabase-native (not a NestJS/Express tier)

The existing app already enforces every permission and money rule in **Postgres RLS + `security definer` functions**, with **154 rules tested in PGlite** (`backend/tests`). That is the backend's business-logic tier, and it's done and proven. Putting a Node API in front of it would re-home that logic into services, double the surface to secure, and add a process to scale — for no gain on a 7-day timeline. So:

- **Data + authorization + money rules** live in SQL (tables, RLS, `security definer` functions). Functions raise human-readable errors the clients show as-is.
- **Server-side logic that can't live in the DB** (signing machine commands, calling the SSLCommerz payment gateway, cron jobs, inbound webhooks) lives in **Edge Functions** (Deno). These hold the service key.
- **Clients** (mobile, web) only ever call the SDK, which calls supabase-js (RLS applies) or an Edge Function.

"Modular backend" here means **vertical slices across these layers**, not a folder of controllers. See [Modules](#modules).

## Modules

A module is one domain owned end-to-end: its SQL, its edge functions (if any), its SDK slice, and its shared types. Keeping a module's pieces named and numbered together is how a team of agents works in parallel without colliding. Registry: `backend/MODULES.md`.

| Module | Owns | DB (`backend/supabase/migrations`) | Edge fn | SDK (`packages/sdk/src`) | Types (`packages/shared/src`) |
| --- | --- | --- | --- | --- | --- |
| `auth` | sign-in, sessions, identity linking | auth triggers, `profiles` insert | — | `auth.ts` | `auth.ts` |
| `identity` | profiles, roles, KYC, player cards | `profiles`, `kyc`, card photos | — | `identity.ts` | `identity.ts` |
| `turfs` | turfs, slots, owners, memberships | turfs/slots/plans/members | — | `turfs.ts` | `turfs.ts` |
| `matchmaking` | lobbies, meet, invites, chat | lobbies, connections, messages | — | `matchmaking.ts` | `matchmaking.ts` |
| `games` | games, matches, referee, stats, cups | games, events, stats, tournaments | — | `games.ts` | `games.ts` |
| `wallet` | balance, points, ledger, top-ups | `wallet_ledger`, points | — | `wallet.ts` | `wallet.ts` |
| `payments` | SSLCommerz, bKash, Bangla QR, settlement | payments table, settle RPC | `payments-*` | `payments.ts` | `payments.ts` |
| `vending` | drinks machines, vend protocol | machines, orders | `iot-*` | `vending.ts` | `vending.ts` |

**Module boundaries are a hard rule.** A screen in `matchmaking` must not read a `wallet` table directly — it calls `sdk.wallet.*`. Cross-module reads go through the owning module's SDK. This is what lets us scale the team and, later, extract a module if one ever needs its own service.

## Demo mode and live mode (the two-mode contract)

The app ships a full **demo mode** so the entire product is playable offline with zero setup — trials, selling to turf owners, and always-available QA. **Every user-facing data action must work in both modes.**

- **Demo** (no Supabase env): the `apps/mobile` store (`useLineUp`) implements every action locally over seed data (`src/data/seed.ts`), persisted to AsyncStorage. Any phone + any 6-digit code signs in. Realtime is a simulated city (`realtime/mock.ts`), vending is a fake machine (`iot/demoRadio.ts`), payments "settle" after a few seconds. The **ambient live-city** (seeded matches ticking around you via `tickMatch` / `match.event`) exists **only here** — it has no live counterpart by design.
- **Live** (`EXPO_PUBLIC_SUPABASE_URL` + key set): `installBackend()` blanks the store and `BackendBridge` loads the signed-in user's world with **one** `GET /api/world` call (`load.ts`; the backend runs ~35 queries as the caller and sends the rows, and `map.ts` maps them). Every write goes to the backend API (`api()` in `src/backend/api.ts`) by one of **three paths** — do not assume everything is a `sync.ts` override:

  | Live path | Used for | Backend module |
  | --- | --- | --- |
  | `sync.ts` action overrides → `api()` | booking, lobbies, connections, memberships, KYC, shop, referee assignment, results… | `turfs`, `matchmaking`, `identity`, `games`, `shop`, `wallet` |
  | `realtime.publish()` (`realtime/supabase.ts`) → `api()` | chat messages, check-in, lobby invites, and whole-game push (`pushGame` → `POST /api/games/:id/sync`) | `matchmaking`, `turfs`, `games` |
  | Payment / IoT routes → realtime table events → `refresh()` | top-ups, settlement, vend settlement, stock, orders | `payments`, `iot`, `wallet` |

  Plus: `RealtimeBridge` watches the store and auto-publishes a **referee's** `game.update` → `pushGame()`, so referee actions (`startGame`, `logEvent`, `endGame`…) persist **without** a `sync.ts` override. Top-up/`spend` likewise run only in demo; live mode reloads the wallet from the server after settlement.

  The realtime **subscription** is the one data-adjacent thing the app still opens on Supabase itself (ADR #8). It carries signals ("game g-1 changed", filtered by RLS), and the app then fetches what changed through the API.

**The contract:** add a feature and it must work in both modes — but *how* the live path is wired depends on the feature; pick the right one of the three paths above, not reflexively a `sync.ts` entry. Either way the live side is a backend route (business logic in its module's service, calling the tested SQL function as the caller) plus a thin `api()` call in the app — never supabase-js from a screen or the store.

## Auth (summary — full design in [AUTH.md](AUTH.md))

Supabase Auth is the single identity provider for all surfaces. v1 methods: **phone OTP, email+password, Google, Apple**. One user can link several of these. `profiles` (keyed by `auth.uid()`) carries role (`player` | `owner` | `referee`) and is the join point for RLS. Mobile stores the session in SQLite-backed storage; web uses cookies via `@supabase/ssr`. Auth logic is wrapped in `packages/sdk/src/auth.ts` so both clients behave identically.

## Designed to scale

Targets: tens of thousands of users, Dhaka-dense turf/slot traffic, live match + map updates. How the design holds up:

- **Postgres first.** Index every RLS predicate and every foreign key a hot query filters on (`profile_id`, `turf_id`, `game_id`, slot `(turf_id, hour)`). An RLS policy runs on every row — keep predicates sargable and wrap `auth.uid()` in `(select auth.uid())` so it's evaluated once per query. Load-check with `explain (analyze)` on seed-scale data before merging a hot path.
- **Connection pooling.** Clients connect through Supavisor (transaction mode) — never the direct 5432 port from serverless/edge. Edge Functions reuse a pooled client.
- **Realtime budget.** Realtime is for *signals*, not bulk sync: match ticks, slot changes, chat, lobby opens (see `RealtimeEvent`). Subscribe to narrow channels (`turf:<id>`, `game:<id>`), not table-wide firehoses, and fan out from a single channel where possible (the app already does this).
- **Read-heavy lists** (nearby turfs, the map, leaderboards) are served from indexed views / `security definer` functions and cached client-side; they tolerate seconds of staleness.
- **Write paths that touch money** (vend, top-up, settlement, booking) go through `security definer` functions that are atomic and idempotent — a retried payment must not double-credit. Idempotency keys on payments and vend orders.
- **Rate limits** in the API server (`backend/src/middleware/rateLimit.ts`), counted per verified person, per phone number or email for sign-ins (OTP sends: 3 per number per 10 min), and per IP only as a generous flood ceiling, because Bangladesh's mobile carriers put many subscribers behind one IP. In memory per instance; a shared store (Redis) once there is more than one.
- **Observability** from day one: one structured log line per request (pino; method, url, status, user, request id; never headers or bodies), the request id echoed in `x-request-id` and in every 5xx body, Supabase logs/metrics, and the `jobs` table: each scheduled job's last run, result and error, with `late` in `GET /api/jobs` once a job hasn't worked in three of its intervals.
- **Measured, not guessed.** `npm run bench:db` runs the read model's hot queries under RLS at a year's scale and fails on a whole-table read or rows read only to be thrown away. `test:db` fails on any foreign key without an index.
- **Horizontal headroom.** When a single Postgres isn't enough: read replicas for the read-heavy lists, then (only if a module truly needs it) extract that module behind an Edge Function or its own service — the module boundary is already the seam.

## User-centric commitments

- **Offline-first demo** stays — zero-setup trial, and a graceful degraded mode when the network drops (`problem()` turns errors into actions).
- **Fast, few-tap auth** — one method, one tap, no dead ends; social and phone both land on the same onboarding.
- **Bilingual** — Bangla + English in one type family (Anek Bangla). Copy rules in [CONVENTIONS.md](CONVENTIONS.md).
- **Accessible** — status is always words backed by colour, 4.5:1 contrast (tokens already pass), reduced-motion honoured, 44pt targets.
- **Performance budgets** — cold start, time-to-interactive on the home/matchday screen, and list scroll are tracked; heavy visuals (`Ball3D`, backdrop) already respect reduced motion.

## Repository shape (target)

```
lineup/
├── apps/
│   ├── mobile/        # Expo app (today's src/ lives here). Its own AGENTS.md.
│   └── web/           # Next.js, built last. Its own AGENTS.md.
├── backend/           # the backend: Express API server + Supabase. Its own AGENTS.md.
│   ├── src/           # Express 5 API server (modular services), run with tsx
│   ├── api/           # serverless entry (Vercel) + vercel.json
│   ├── supabase/      # migrations, functions (edge), seed.sql, config.toml
│   ├── tests/         # PGlite RLS/money tests (npm run test:db)
│   └── MODULES.md     # the module registry above, kept current
├── firmware/          # ESP32-S3 drinks machine (its own PlatformIO build + CI job)
├── docs/              # this folder
├── scripts/           # install-all.mjs (per-project installs)
└── package.json       # root scripts only — no deps, no workspaces; each project installs its own node_modules
```

No shared `packages/` folder: each project is self-contained (frontend → backend API → database). The apps own their types and design tokens; the backend owns data access.

Getting from today's single-app repo to this is [MONOREPO.md](MONOREPO.md) (Day 1 of the [roadmap](ROADMAP.md)).

## Decisions

| # | Decision | Date | Why |
| --- | --- | --- | --- |
| 1 | Supabase-native backend; no Node API tier | 2026-11-21 | Reuse 154 tested RLS/money rules; fewer moving parts; fits 7-day scope |
| 2 | Turborepo monorepo, npm workspaces | 2026-11-21 | Share types/SDK/theme across app + web + backend from one place |
| 3 | v1 auth: phone OTP + email/password + Google/Apple | 2026-11-21 | Phone already wired; email eases web+testing; Apple required once Google is offered |
| 4 | All client data access through `packages/sdk` | 2026-11-21 | Keeps demo/live modes in sync; keeps module boundaries; enables web reuse |
| 5 | Isolated per-project installs; **supersedes #2** (drop Turborepo + npm workspaces) | 2026-11-21 | Each project owns its `node_modules`/lockfile, no root hoisting; local packages linked with `file:` deps. Root scripts orchestrate with `npm run … --prefix`; install with `npm run install:all`. See [MONOREPO.md](MONOREPO.md). |
| 6 | Add an Express API tier **inside `backend/`** (`backend/src`); **revises #1** (no longer "no Node API tier") | 2026-11-21 | A unified, deployable (Vercel) HTTP backend apps + web call, business logic in modular services. It lives in `backend/` alongside the Supabase data layer it fronts (`backend/supabase`): verifies the Supabase JWT, keeps authz/money in the tested SQL functions (RLS retained, `test:db` still the source of truth) rather than re-deriving them in JS. First slice: the EPS payments routes moved off Expo Router into `backend/src/modules/payments`. |
| 7 | **Frontend → backend API → database**; dissolve the shared `packages/` folder; **revises #4** (retire `packages/sdk`) | 2026-11-21 | The apps reach data only through the backend's HTTP APIs; only the backend touches Supabase. No shared client SDK — the direct-to-Supabase `packages/sdk` is retired. `theme` + `shared` types moved into `apps/mobile` (it owns them); `config` inlined. Each project is self-contained, no root `packages/`. **In progress:** the mobile app's live mode still calls Supabase directly until its paths move behind the backend API. |

| 8 | **All app data through the backend; realtime stays direct.** Completes #7 for the mobile app | 2026-11-22 | Reads are one `GET /api/world` (one round trip instead of ~35 on a phone network, and the queries can change without shipping an app build); writes are per-module routes calling the same SQL functions as the caller. Two things stay on supabase-js in the app: the sign-in **session** (stored and refreshed on the phone) and the **realtime subscription**, because an Express server on Vercel can't hold websockets and Supabase Realtime already filters by RLS. It only carries signals; what changed is fetched through the API. Photos upload at a one-time signed URL the backend issues for the caller's own folder, so image bytes skip the server. Verified end to end on hosted by `npm run smoke:hosted`. |
| 9 | **Three ways to pay online: SSLCommerz, bKash direct, Bangla QR; EPS is removed** | 2026-11-22 | SSLCommerz's hosted checkout covers every wallet, card and bank; bKash's own tokenized checkout goes straight to the most-used wallet (kept or dropped once bKash's terms are settled); Bangla QR (Bangladesh Bank's interoperable QR) pays points top-ups and the drinks machines from any bank or wallet app. Each payment records its gateway (`payments.provider`), and `settle_payment(..., via)` refuses a confirmation from any other. Nothing settles on a callback's word: SSLCommerz's IPN and return, and bKash's callback, only say *which* payment changed; the server asks the gateway itself (SSLCommerz's status by `tran_id`; bKash execute, then query) and settles only a confirmed, matching amount in taka. Bangla QR has no standard notification API (each acquirer has its own; bKash's QR notification doesn't even carry our reference), so the server takes one HMAC-signed notification shape and a small adapter per acquirer feeds it. bKash allows two token grants an hour, so its token lives in the database (`gateway_tokens`), shared by every server instance. Routes: `/api/payments/*`. Migration 009. |

| 10 | **The API server checks tokens itself, against the project's JWKS** | 2026-11-23 | `requireUser` used to ask Supabase Auth (`getUser`, ~100 ms) before every call. Supabase signs access tokens with an asymmetric key (ES256 here) and publishes the public half, so the server checks signature, expiry, audience, issuer and role itself (`src/lib/jwt.ts`, ~0.4 ms, keys cached, refetched on rotation). That is exactly what PostgREST does with the same token on every query, so no access is widened. A token it can't decide (legacy HS256, keys unreachable) still goes to Supabase Auth. What local checks can't see is a session ended before its token expires (up to an hour), so signing out, `/me`, linking an email and deleting the account ask Supabase Auth every time (`requireUserStrict`). |

| 11 | **Scheduled jobs are API routes a scheduler calls; Supabase's pg_cron is the scheduler** | 2026-11-23 | The jobs live in the server's `jobs` module (`/api/jobs/<name>`, `CRON_SECRET`), not in Edge Functions, so each one calls the owning module's service or tested SQL function like any route does, and `reconcile` can reach the gateways with the server's own clients. Any scheduler can call them; we use pg_cron + pg_net from the same Supabase project (every few minutes on any plan; Vercel Cron's free tier runs only daily). Every job is safe to repeat or overlap. Money only moves the way it does elsewhere: `refunds` goes through `release_vend` (and a drop reported after a refund takes it back, once), `reconcile` only settles what a gateway confirms and never marks a payment failed, since `settle_payment` ignores a confirmation for a failed payment. Migration 011. |

Supersede a row with a new dated row; don't edit history.
