# Handoff & ownership

How work passes between people and Claude agents without dropping context or colliding — the thing that makes a modular codebase actually parallelizable on a 7-day clock.

## Ownership map

One owner per module (a person, who may drive a Claude agent on it). Fill in before Day 1.

| Module | Owner | Backup |
| --- | --- | --- |
| `auth` | | |
| `identity` | | |
| `turfs` | | |
| `matchmaking` | | |
| `games` | | |
| `wallet` | | |
| `payments` | | |
| `vending` | | |
| Foundation / monorepo / CI | | |

The owner owns the module across all layers (SQL, edge, SDK, types, UI that's module-specific). Cross-module needs go through the owner's SDK slice or a handoff — never a side reach into another module's tables.

## Branching & integration

- **Integration branch: `development`.** Every day/feature branch is cut from it and merged back into it. Always start a new branch from an up-to-date `development`.
- Branch names: `dayN-<slug>` for a day's work (e.g. `day1-monorepo`), or `feat/<module>-<slug>` for a feature.
- When a day/feature branch is done and `npm run check` is green, merge it into `development`, then cut the next branch fresh from `development`.
- `master` stays releasable. Promote `development` → `master` only at a green, demoable checkpoint (e.g. the v0 launch).
- **Commits and pushes are authored by `habib-153`** (the repo's git identity — already set). **No co-author / `Co-Authored-By` trailers** on any commit or PR description.

## Definition of done (every task)

A task is done only when **all** hold:

- [ ] Works in **both** demo and live modes (two-mode contract).
- [ ] Permission/money rules are in SQL and covered by `npm run test:db`.
- [ ] `npm run check` green (typecheck, lint, test:db, test:iot, test:firmware).
- [ ] Frontend data access goes through the backend API; no stray supabase-js in a frontend. Each project owns its own types.
- [ ] Copy/design follow [CONVENTIONS.md](CONVENTIONS.md) (turf-not-pitch, one volt action, status-as-words…).
- [ ] Docs updated if a rule/decision/module-map changed.
- [ ] For auth/core/money: verified **on the hosted Supabase project**, not only demo.

## Writing a handoff

When you pass a module (person→person, or to/from an agent), leave a short note in the PR or an issue with exactly this:

1. **State** — what works, what's stubbed, what's demo-only vs. live.
2. **Where** — the files touched, the migration number, the SDK slice, the edge function.
3. **Next** — the next 1–3 concrete steps.
4. **Watch out** — known bugs, hosted-vs-demo gaps, anything not yet run end-to-end.
5. **Verify** — the exact command(s)/steps to confirm it works (e.g. "`npm run machine:sim -- vm-kala` then scan on device").

Keep it to the five headings. A handoff that can't be read in a minute isn't one.

## Working with Claude agents

- **One agent per module**, scoped to that module's slice across layers. Point it at the module's row in [ARCHITECTURE.md](ARCHITECTURE.md#modules) and `backend/MODULES.md`.
- Agents must stay in their module and call other modules' SDK, same as people. If a task spans modules, split it or coordinate owners first.
- Give an agent the **definition of done** above and require `npm run check` before it reports done.
- Agents read the versioned Expo docs before Expo/EAS/RN work (pinned SDK 58) — never from memory.
- For parallel work, keep agents on non-overlapping files; the module boundary is the collision boundary.

## Daily cadence (sprint)

- Start: 10-min sync — yesterday's done, today's one goal per owner, blockers.
- Midday: integration branch is green? If red, that's the room's first priority.
- End: each owner leaves a one-line state on their module in the standup channel; anything half-done gets a written handoff (above) so the next session (human or agent) picks up cold.

## First end-to-end against hosted Supabase

The repo has **never run end-to-end against a hosted Supabase project** (README). The first module to do so (auth, Day 3) will hit first-run issues — env wiring, redirect URLs, RLS gaps. Budget for it, and write down every fix in the auth PR so the next module doesn't rediscover them. Local run instructions: [DEMO.md](DEMO.md).

What the first run against hosted found (auth, 2026-11-22):
- **Check the hosted schema before trusting it.** The project already had an older, unrelated schema that was missing `referees`, `wallet_ledger`, `tournaments` and more. A few matching table names made it look migrated. Compare the API's tables and functions with `supabase/migrations` (or the CLI's migration history), not a spot check.
- **No default grants to `anon`/`authenticated` on `public`.** The migrations hand out table and column grants one by one, and `test:db` runs them with no default privileges. A plain `supabase start` (and a fresh dashboard project) grants everything on new tables by default, which defeats the column-level grants on `owner_kyc`, `shop_orders` and `turf_items`. The hosted reset set only `service_role` defaults. A migration that revokes those defaults would make local match hosted.
- **Hosted demo data has no machine keys.** The seed's keys are `sha256("lineup-dev:<id>")`, which anyone can work out from the repo, so on hosted the machines are listed but can't vend or pair until real keys are issued.
- **Supabase's built-in email sender only sends to the project team.** Set up custom SMTP before anyone else signs up by email ([AUTH-SETUP.md](AUTH-SETUP.md#email)).

What moving the app's data behind the backend found (core data, 2026-11-22, by `npm run smoke:hosted`):
- **Column grants decide what an insert may carry.** `games` grants `insert` on some columns only; `best_id` and `ended_at` are update-only. Sending the whole game on its first upload is a `permission denied`. Check `grant insert (…)` in `20261107000002_security.sql` before writing a new insert.
- **SQL functions raise readable messages with standard codes** ("List or claim the turf first" is `42501`, some duplicates are `23505` with their own words). Map only Postgres's *own* wording (`permission denied…`, `row-level security…`, `duplicate key value…`) to generic text; keep the rest word for word (`dbError` in `backend/src/lib/http.ts`).
- **Storage upserts need a read policy.** `avatars` has insert/update/delete policies but no select, so an upload with `upsert` is refused by RLS. Paths are unique per upload (`<uid>/<kind>-<time>.jpg`), so upload without upsert. The old direct-upload code had the same bug.
- **Realtime needs a real session, not just a token.** A supabase-js client given only `realtime.setAuth(token)` joins as anon, and RLS hides every row from it. The app is fine (it holds the session via `setSession`); test clients must do the same.
- **A batch insert fails whole on one duplicate.** A retried game upload used to lose the new events alongside the repeated one. Event inserts are now `ON CONFLICT DO NOTHING`.
- **Web export in live mode crashed** at server rendering (`installBackend` saving to `localStorage` in Node). It's skipped there now; the browser installs it on load.

What running money and vending on hosted found (Day 5, 2026-11-22, by `npm run smoke:hosted`, 125 checks):
- **A bulk insert through PostgREST sends `null` for any column one row sets and another doesn't**, and that overrides the column's default. Two machines inserted in one call, one with a name and one without, failed on `name not null`. Give every row the same keys, or insert separately.
- **A can that jams isn't put back on sale.** `release_vend` refunds a paid order that failed, but leaves the stock down, because nobody knows whether the can is stuck in the coil or fell. The turf recounts. Only an unpaid order that's cancelled or expires restocks.
- **The realtime check can be flaky.** One run in four, `p2 hears the message live` missed the signal while the server's own subscriber heard it. Rerun before you chase it; if it repeats, look at the subscribe timing in the smoke test, not the app.
- **SSLCommerz's docs don't define `verify_sign`,** or how the return URLs are called. So the server reads our own query string on return (GET or POST), never SSLCommerz's form, and settles only after asking SSLCommerz by `tran_id`.

What the bKash and Bangla QR docs said (2026-11-22), so nobody rediscovers it:
- **bKash allows two token grants an hour**, and blocks the app for an hour past that. A serverless server that grants on every cold start would lock itself out, so the token is in `gateway_tokens` and renewed with the refresh token (30 days).
- **bKash's callback says `paymentID`; its JSON says `paymentId`.** The callback route reads both.
- **bKash's docs disagree on `Authorization`**: the table says `Bearer <id_token>`, the curl sample sends the bare token. We send the bare token; `BKASH_AUTH_BEARER=1` switches. Check in the sandbox.
- **A bKash payment can be executed once, ever**, even if that execute failed. Execute happens only in the callback after `status=success`; everything else uses query.
- **Bangla QR has no standard merchant notification.** bKash's QR notification (SNS-style) carries no merchant reference, only its own trxID, so it can't be matched to our payment without its transaction search. That's why the server takes one signed shape and each acquirer gets an adapter.
- **Bangladesh Bank's Bangla QR page blocks automated reads**, so the encoder (EMVCo merchant-presented: tags 00, 01, 26 with a GUID, 52, 53 `050`, 54, 58 `BD`, 59, 60, 62/05 reference, 63 CRC) hasn't been checked against the circular itself. Check it with the acquirer's spec when one is chosen.

