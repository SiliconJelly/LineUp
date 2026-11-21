# Conventions & skills

How we write code so the whole project reads as one hand — across a team and across Claude agents. These are enforceable in review; a PR that breaks one gets changed. Per-surface specifics live in each package's `AGENTS.md`.

## The rules that matter most here

1. **Frontend → backend API → database.** The apps reach data only through the backend's HTTP APIs; only the backend (`backend/src`) touches Supabase. A frontend importing `@supabase/supabase-js` for app data is a bug. *(In progress: the mobile app's live mode still calls Supabase directly until its paths move behind the backend API.)*
2. **Every user-facing data action works in both demo and live modes.** But *how* live is wired depends on the feature — it may be a `sync.ts` override, a `realtime.publish()` event, or a payment/IoT API route that settles and refreshes. Don't assume every action needs a `sync.ts` entry (chat, check-in and the referee game flow don't). See the three live paths in [ARCHITECTURE.md](ARCHITECTURE.md#demo-mode-and-live-mode-the-two-mode-contract).
3. **Authorization and money live in SQL, not clients.** Never gate a money/permission rule only in the app — it must be an RLS policy or a `security definer` function, and covered by `npm run test:db`. The client shows the error the function raises.
4. **Respect module boundaries.** Cross-module data goes through the owning module's SDK slice, never a direct table read. Modules: [ARCHITECTURE.md](ARCHITECTURE.md#modules).
5. **Each project owns its types.** The mobile app's domain types live in `apps/mobile/src/data/`; the backend's request/response types + zod schemas live in its modules (`backend/src/modules/<name>/*.schema.ts`). There is no shared `packages/` folder.
6. **Keep `npm run check` green.** Typecheck, lint, `test:db`, `test:iot`, `test:firmware`. Add tests with rules; don't merge red.

## TypeScript

- `strict` on. No `any` in shipped code; use `unknown` + narrowing. No non-null `!` on values that can really be null.
- Model illegal states out of existence where cheap (discriminated unions like `RealtimeEvent`).
- Path aliases: `@/*` inside each project. No cross-project imports — projects are self-contained and talk over the backend's HTTP API.
- Validate data crossing a trust boundary (API request body, payment webhook, QR payload) with a zod schema in the backend module (`backend/src/modules/<name>/*.schema.ts`).

## Backend (SQL + edge)

- Migrations are **append-only**, numbered, prefixed with a `-- module:` comment. Never edit a shipped migration; add a new one.
- Permissions via RLS; wrap `auth.uid()` as `(select auth.uid())` in policies so it's evaluated once. Index every column an RLS predicate or hot query filters on.
- Money/multi-row writes go in `security definer` functions that are **atomic and idempotent** (idempotency key on payments/vend). Raise messages a person can act on — the app shows them verbatim.
- `seed.sql` is **generated** from `apps/mobile`'s seed data — edit the source, run the generator, never hand-edit `seed.sql`.
- Edge Functions hold the service key; validate input, rate-limit, log structured. Nothing else may use the service key.

## Mobile (Expo)

- Follow `apps/mobile/AGENTS.md`: **fetch the versioned Expo docs before using any Expo/EAS/RN API** (Expo breaks things every SDK), `expo install` for deps, Expo Router for nav, never hand-edit `ios/`/`android/`.
- Platform splits via `*.native.ts` / `*.ts` / `*.web.ts` siblings behind a shared interface (as `iot/ble`, `iot/notify` do) — don't branch on `Platform.OS` inside logic.
- Screens are thin: they call store actions / SDK and render. Business logic lives in the store, SDK, or SQL.

## Design & copy (from DESIGN.md — "Floodlit")

Design tokens live in each frontend (the mobile app's `src/theme/`, `floodlit.ts`). Keep the web app visually consistent. Rules that show up in review:

- **One volt primary action per screen** (`grad.action`, black text). Everything else steps back.
- **Say "turf", never "pitch"** in UI copy. One word for the place, everywhere.
- **Status is always words**, with colour backing the word up, never replacing it.
- **Points are always labelled "points"** (worth ৳1 each). Money-in is mint (`go`), never confused with volt.
- **Wallet brand colours** (bKash pink, Nagad orange, Rocket purple) appear only on their own pay chips.
- **Motion respects `useReducedMotion`** and the OS setting.
- **Bilingual, accessible:** Anek Bangla for Bangla+Latin; 4.5:1 contrast (tokens pass); 44pt targets.
- Copy is plain and actionable; errors tell the person what to do.

## Git & PRs

- **Integration branch: `development`.** Cut each day/feature branch from it (`dayN-<slug>`, or `feat/<module>-<slug>` / `fix/<module>-<slug>`) and merge back into it; then start the next branch from an updated `development`.
- **Author commits as `habib-153`; no `Co-Authored-By` trailers** (commits or PRs). `master` stays releasable.
- Keep PRs to one module where possible; name the module in the title.
- A PR is mergeable only when `npm run check` is green and the [HANDOFF.md](HANDOFF.md) definition-of-done is met.
- Don't commit secrets (`.env.local`, keys). Don't commit `ios/`/`android/` (generated).

## Agent working style

- Before touching an Expo/EAS/RN API, fetch the versioned docs — don't answer from training data (the app pins SDK 58).
- Stay inside your module; if a change needs another module, call its SDK or hand off (don't reach across).
- Run `npm run check` before declaring done. Report failures honestly with output.
- Update the doc when you change the rule: architecture decisions → [ARCHITECTURE.md](ARCHITECTURE.md); module map → `backend/MODULES.md`; conventions → here.
