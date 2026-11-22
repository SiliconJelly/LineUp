# backend — agent guide

The backend is **two layers in one folder**: an **Express 5 + TypeScript API server** (`src/`) that the apps and web call, and the **Supabase data layer** (`supabase/`) it sits in front of — Postgres + RLS + `security definer` functions that remain the source of truth for authorization and money. Project-wide rules: root [AGENTS.md](../AGENTS.md), [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md), [docs/CONVENTIONS.md](../docs/CONVENTIONS.md).

Isolated install — its own `node_modules` (`cd backend && npm install`; see [docs/MONOREPO.md](../docs/MONOREPO.md)).

## Layout

```
backend/
├── src/                # Express API server (TypeScript, run with tsx)
│   ├── server.ts       # listen (local / long-running)
│   ├── app.ts          # builds the app: middleware + module routers
│   ├── config/env.ts   # all process.env access, typed
│   ├── lib/            # shared infra: supabase clients, eps gateway
│   ├── middleware/     # auth (verify Supabase JWT), error, rateLimit
│   └── modules/<name>/ # <name>.{routes,controller,service,schema}.ts
├── api/index.ts        # serverless entry (Vercel); vercel.json rewrites here
├── supabase/
│   ├── migrations/     # numbered SQL: tables, RLS, security-definer functions
│   ├── functions/      # Edge Functions (Deno), where still used
│   ├── seed.sql        # GENERATED from apps/mobile seed data — never hand-edit
│   └── config.toml
├── tests/              # PGlite harness: npm run test:db
└── MODULES.md          # module registry (which files belong to which domain)
```

Run the Supabase CLI against this package: `npx supabase <cmd> --workdir backend/supabase`.

## Commands

```bash
npm run dev        # Express server, tsx watch on :8080
npm start          # run the server (tsx)
npm run typecheck  # tsc --noEmit (server)
npm test           # server tests (node --test, src/**/*.test.ts)
npm run test:db    # applies migrations + seed in in-memory PGlite, checks RLS/money per role
npm run test:iot   # vend protocol end to end against src/modules/iot signing (+ spec drift check)
npm run machine:sim # pretend drinks machine polling this server (:8080)
npm run seed:sql   # regenerates supabase/seed.sql from the app's seed data
npx supabase start # local stack (Docker); npx supabase db reset to apply migrations + seed
```

## Server (Express) rules

- **Business logic lives in `modules/<name>/*.service.ts`.** Controllers are thin (parse/validate → call service → send). Routes wire paths + middleware. Validate input with zod (`*.schema.ts`). Add a module: make the folder, then one `app.use('/api/<name>', …)` line in `app.ts`.
- **Identity is Supabase's.** Clients send the Supabase JWT (`Authorization: Bearer`). `identify` checks it on every request against the project's JWKS (`src/lib/jwt.ts`, no round trip) and `requireUser` requires it (falling back to Supabase Auth for a token it can't decide; `requireUserStrict` always asks Supabase Auth, for sign-out, `/me`, linking an email and deleting the account); routes touching the caller's data use `userDb(req)` (a client scoped to their token) so **RLS + the SQL functions still enforce permissions and money** — the server never widens them. The secret key (`asServer()`) is only for settling confirmed payments.
- **Don't re-derive money logic in JS.** Where a tested `security definer` SQL function exists (`start_payment`, `settle_payment`, …), the service calls it.
- **One error shape:** throw `HttpError(status, message)`; the handler renders `{ error }`. Express 5 forwards async errors — no try/catch boilerplate. Never log tokens or secrets.

## Supabase / SQL rules

- **Migrations are append-only and numbered.** Never edit a shipped migration — add a new one.
- **All permission and money logic lives here**, as RLS policies and `security definer` functions — not in clients, not re-implemented in the server. Functions raise human-readable messages the app shows verbatim.
- **Keep `npm run test:db` green and growing.** Every new rule gets a test for who can and can't do the thing (owner, referee, captains, players, stranger, anon, server). Don't merge with fewer passing rules than before.
- **Performance:** index every column an RLS predicate or hot query filters on; wrap `auth.uid()` as `(select auth.uid())` in policies. Check hot paths with `explain (analyze)`.
- **Money paths are atomic + idempotent** (idempotency key on payments/vend) — a retry must never double-credit.
- **`seed.sql` is generated** — edit the app's seed source and run `npm run seed:sql`.
- **Vend protocol** (the shared spec + firmware) must keep `npm run test:iot` and `npm run test:firmware` green; spec, firmware, tests and dev keys change together.

## Auth & modules

Auth design: [docs/AUTH.md](../docs/AUTH.md). Module map and the files each owns: [MODULES.md](MODULES.md).
