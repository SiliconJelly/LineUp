# backend — agent guide

The Supabase-native backend: Postgres + RLS + Auth + Storage + Realtime + Edge Functions. This *is* the server — there is no separate API process. Project-wide rules: root [AGENTS.md](../AGENTS.md), [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md), [docs/CONVENTIONS.md](../docs/CONVENTIONS.md).

> Today's `supabase/` folder moves here on Day 1 ([docs/MONOREPO.md](../docs/MONOREPO.md)) as `backend/supabase/`.

## Layout

```
backend/
├── supabase/
│   ├── migrations/   # numbered SQL: tables, RLS, security-definer functions
│   ├── functions/    # Edge Functions (Deno): payments-*, iot-*, jobs-*, hooks-*
│   ├── seed.sql      # GENERATED from apps/mobile seed data — never hand-edit
│   └── config.toml
├── tests/            # PGlite harness: npm run test:db
└── MODULES.md        # module registry (which files belong to which domain)
```

Run the Supabase CLI against this package: `npx supabase <cmd> --workdir backend/supabase` (or set it as the project root).

## Commands

```bash
npm run test:db     # applies migrations + seed in in-memory PGlite, checks RLS/money rules per role
npm run seed:sql    # regenerates supabase/seed.sql from the app's seed data
npx supabase start  # local stack (Docker)
npx supabase db reset  # apply migrations + seed to local
```

There's no test framework — `tests/database.test.mjs` is a Node script with an `ok(name, cond)` helper and no filtering. "Run one test" = run the suite. New Node scripts that import app/SDK TS use `scripts/ts-hooks.mjs`.

## Rules

- **Migrations are append-only and numbered.** Never edit a shipped migration — add a new one. Head each with `-- module: <name>`.
- **All permission and money logic lives here**, as RLS policies and `security definer` functions — not in clients. Functions raise human-readable messages the app shows verbatim.
- **Keep `npm run test:db` green and growing.** Every new rule gets a test for who can and can't do the thing (owner, referee, captains, players, stranger, anon, server). Don't merge with fewer passing rules than before.
- **Performance:** index every column an RLS predicate or hot query filters on; wrap `auth.uid()` as `(select auth.uid())` in policies. Check hot paths with `explain (analyze)`.
- **Money paths are atomic + idempotent** (idempotency key on payments/vend) — a retry must never double-credit.
- **Edge Functions** hold `SUPABASE_SECRET_KEY` (service role, bypasses RLS). Nothing else may. Validate input with `@lineup/shared` zod schemas; rate-limit OTP and payment initiation; log structured.
- **`seed.sql` is generated** — edit the app's seed source and run `npm run seed:sql`.
- **Vend protocol** (`iot-*` functions + the shared spec) must keep `npm run test:iot` and `npm run test:firmware` green; the spec, firmware, tests and dev keys change together.

## Auth & modules

Auth design: [docs/AUTH.md](../docs/AUTH.md). Module map and the files each owns: [MODULES.md](MODULES.md).
