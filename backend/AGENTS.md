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
│   ├── lib/            # shared infra: supabase clients, jwt, http plumbing, sslcommerz/bkash/banglaqr, iot protocol copy
│   ├── middleware/     # auth (verify Supabase JWT), error, rateLimit
│   └── modules/<name>/ # <name>.{routes,controller,service,schema}.ts
├── api/index.ts        # serverless entry (Vercel); vercel.json rewrites here
├── scripts/            # smoke:hosted, sandbox:gateways, jobs, machine:sim, seed generator
├── supabase/
│   ├── migrations/     # numbered SQL: tables, RLS, security-definer functions
│   ├── functions/      # Edge Functions (Deno), where still used
│   ├── seed.sql        # GENERATED from apps/mobile seed data — never hand-edit
│   └── config.toml
├── tests/              # PGlite harness: test:db, bench:db, test:iot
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
npm run bench:db   # the world's hot queries (and the jobs') under RLS at a year's scale; fails on a whole-table read
npm run smoke:hosted -- --yes      # every live path through the API against the project in .env (throwaway accounts)
npm run sandbox:gateways -- --yes  # real SSLCommerz/bKash sandbox calls
npm run jobs -- --yes [job]        # run the scheduled jobs once against the project in .env; --status only looks
npm run seed:sql   # regenerates supabase/seed.sql from the app's seed data
npx supabase start # local stack (Docker); npx supabase db reset to apply migrations + seed
```

## Server (Express) rules

- **Business logic lives in `modules/<name>/*.service.ts`.** Controllers are thin (parse/validate → call service → send). Routes wire paths + middleware. Validate input with zod (`*.schema.ts`). Add a module: make the folder, then one `app.use('/api/<name>', …)` line in `app.ts`.
- **Identity is Supabase's.** Clients send the Supabase JWT (`Authorization: Bearer`). `identify` checks it on every request against the project's JWKS (`src/lib/jwt.ts`, no round trip) and `requireUser` requires it (falling back to Supabase Auth for a token it can't decide; `requireUserStrict` always asks Supabase Auth, for sign-out, `/me`, linking an email and deleting the account); routes touching the caller's data use `userDb(req)` (a client scoped to their token) so **RLS + the SQL functions still enforce permissions and money** — the server never widens them. The secret key (`asServer()`) is only for settling confirmed payments.
- **Don't re-derive money logic in JS.** Where a tested `security definer` SQL function exists (`start_payment`, `settle_payment`, …), the service calls it.
- **One error shape:** throw `HttpError(status, message)`; the handler renders `{ error }`. Express 5 forwards async errors — no try/catch boilerplate. Never log tokens or secrets.
- **Relative imports end in `.js`** (`import { env } from '../config/env.js'`), even though the files are `.ts`. The tsconfig is NodeNext, so `npm run typecheck` fails without it. Vercel compiles each file to plain JavaScript without bundling, and Node's ES modules don't guess extensions: an import without one crashes the deployed function on its first request.

## Supabase / SQL rules

- **Migrations are append-only and numbered.** Never edit a shipped migration — add a new one.
- **All permission and money logic lives here**, as RLS policies and `security definer` functions — not in clients, not re-implemented in the server. Functions raise human-readable messages the app shows verbatim.
- **Keep `npm run test:db` green and growing.** Every new rule gets a test for who can and can't do the thing (owner, referee, captains, players, stranger, anon, server). Don't merge with fewer passing rules than before.
- **Performance:** index every column an RLS predicate or hot query filters on; wrap `auth.uid()` as `(select auth.uid())` in policies. Check hot paths with `explain (analyze)`.
- **Money paths are atomic + idempotent** (idempotency key on payments/vend) — a retry must never double-credit.
- **`seed.sql` is generated** — edit the app's seed source and run `npm run seed:sql`.
- **Vend protocol** (the shared spec + firmware) must keep `npm run test:iot` and `npm run test:firmware` green; spec, firmware, tests and dev keys change together.

## Deploying the API

The server is stateless: deploy it anywhere Node 22 runs. Apply new migrations to the database first (a server ahead of its database fails its smoke test, and the app's calls).

**Vercel** (`vercel.json` sends every path to `api/index.ts`): a project with root directory `backend`. `vercel.json` pins framework "Other" (Vercel otherwise picks its Express preset, whose own compile rejects helmet's types) and a one-file `public/` output, which "Other" requires. Vercel runs `npm run build` (the typecheck), then serves `api/index.ts` as one function. `.vercelignore` keeps `.env`, tests and migrations out of the upload. Deployed (staging, against the hosted project, region `sin1` next to its Singapore database): `https://lineup-api-nine.vercel.app`, project `lineup-api`; redeploy with `cd backend && vercel deploy --prod`. Set the environment variables below in the project. Rate-limit counts are in memory, per instance (`src/middleware/rateLimit.ts`).

**A long-running host** (Render, Railway, Fly, a VM): `npm ci && npm start`, listening on `PORT` (default 8080). `tsx` is a dependency, so a production-only install still starts.

Environment (`.env.example` explains each one; never with the `EXPO_PUBLIC_` prefix except the publishable key, which is public):

| Variable | Needed for |
| --- | --- |
| `NODE_ENV=production` | Turns off the test checkouts and `LINEUP_DEV_SETTLE` |
| `SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Everything |
| `SUPABASE_SECRET_KEY` | Settling payments, the drinks machines, the jobs |
| `PUBLIC_URL` | This server's https address, for the gateways' return, callback and IPN URLs |
| `CORS_ORIGINS` | The web app's origins (the phone app doesn't need CORS) |
| `SSLCOMMERZ_*`, `BKASH_*` | Each gateway, once its credentials are in |
| `BANGLA_QR_*` | Bangla QR, once there's an acquirer; without the secret, production shows no QRs |
| `CRON_SECRET` | The scheduled jobs |

Then check `GET /health` (`database: true`, each gateway `live`/`test`/`off`, `jobs: true`), and point the app at the server: `EXPO_PUBLIC_API_BASE` in the EAS environment.

## Scheduled jobs

`src/modules/jobs`: `tick` (every 5 minutes), `refunds` and `reconcile` (every 10), `payouts` (daily: what LineUp owes turfs, for staff to send and mark sent with `mark_payout_sent`). What each does: [docs/FEATURES.md](../docs/FEATURES.md#the-servers-own-work-apijobs-day-7). A scheduler calls `POST /api/jobs/<name>` (or `GET`) with `Authorization: Bearer <CRON_SECRET>`; `GET /api/jobs` lists every job's last run, its result or error, and `late` when it hasn't worked in three of its intervals. Each run is also a row in the `jobs` table. Every job is safe to run twice, or two at once.

Schedule them from Supabase itself (pg_cron calls the API with pg_net). In the SQL Editor, once per project, with the extensions `pg_cron` and `pg_net` on and the secret and URL kept in Vault:

```sql
select vault.create_secret('<CRON_SECRET>', 'lineup_cron_secret');
select vault.create_secret('https://<your-api-host>', 'lineup_api_url');

select cron.schedule('lineup-job-' || job, every, format($job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'lineup_api_url') || '/api/jobs/%s',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lineup_cron_secret')),
    timeout_milliseconds := 30000)
$job$, job))
from (values ('tick', '*/5 * * * *'), ('refunds', '*/10 * * * *'), ('reconcile', '*/10 * * * *'), ('payouts', '0 3 * * *')) as j(job, every);
```

`select * from cron.job_run_details order by start_time desc limit 20` shows whether pg_cron sent them, and `GET /api/jobs` whether they worked. Vercel Cron works too, on a plan that allows runs every few minutes (it sends `GET` with `CRON_SECRET` itself). Before the server is deployed, `npm run jobs -- --yes` runs them from your machine.

## Auth & modules

Auth design: [docs/AUTH.md](../docs/AUTH.md). Module map and the files each owns: [MODULES.md](MODULES.md).
