# 7-day roadmap

Goal: a launch-ready **mobile app on a live Supabase backend**, auth-first. Web is explicitly **out of scope** this week (scaffolded only). This plan is aggressive; the ordering protects the critical path (foundation → auth → core live → money → hardening) so that if a day slips, what ships is still coherent.

Owners: **BE** = backend/SQL, **APP** = mobile, **FS** = either/shared. Fill names in [HANDOFF.md](HANDOFF.md).

| Day | Theme | Work | Owner | Done when |
| --- | --- | --- | --- | --- |
| **1** | Foundation | Turborepo + npm workspaces; move app → `apps/mobile`; extract Supabase → `backend/`; create `packages/{shared,sdk,theme,config}`; move design tokens to `packages/theme`; CI green at root. See [MONOREPO.md](MONOREPO.md). | FS | `npm run check` green from root; app still runs in demo mode |
| **2** | Auth — backend | Finalize `profiles`/role/KYC schema for multi-method auth + identity linking; RLS; configure Supabase Auth (phone, email, Google, Apple) on a hosted project; `packages/sdk/src/auth.ts`; new `test:db` auth cases. | BE | All four methods configured on hosted project; `test:db` green with auth cases |
| **3** | Auth — app | Wire mobile to `sdk.auth` for all four methods; onboarding→role; guards; session persistence; **first end-to-end run against hosted Supabase**. | APP | New user signs in by each method on a device build, reaches role home |
| **4** | Core data live | Run existing features against hosted Supabase: turfs/slots/map, matchmaking/lobbies/chat, games/stats, memberships. Fix `map.ts`/`sync.ts`/`load.ts` bugs surfaced by real data; realtime channels. | FS | A player can find a game, book, and see live updates on hosted backend |
| **5** | Money + vending live | EPS initiate/verify/IPN, Bangla QR; wallet top-up + points; IoT poll/command/settle Edge Functions; `machine:sim` against hosted server; idempotency on money paths. | BE+APP | A top-up and a vend complete end-to-end with `LINEUP_DEV_SETTLE`; no double-credit on retry |
| **6** | Hardening | Error/empty/offline states; rate limits (OTP, payments); indexes on hot paths + `explain analyze`; accessibility + reduced-motion pass; observability (edge logs, `jobs` last-run); QA bug bash. | FS | Hot queries indexed; QA checklist clear; no P0/P1 open |
| **7** | Beta + buffer | EAS production build (iOS + Android); store assets/metadata ([docs/LAUNCH.md](LAUNCH.md)); TestFlight/internal track; final bug bash; **buffer for slippage**. | FS | Signed builds uploaded to both stores' test tracks |

## Guardrails

- **Auth is the gate.** Nothing on Days 4–5 is "done" until it works for a real signed-in user on the hosted backend, not just in demo.
- **Demo mode never breaks.** Every change keeps the offline demo working (two-mode contract in [ARCHITECTURE.md](ARCHITECTURE.md)). It's our always-available QA and sales tool.
- **`npm run check` stays green every day.** A red main branch blocks the whole team on a 7-day clock.
- **Web is scaffolded, not built.** `apps/web` gets a Next.js shell importing `packages/{sdk,theme}` so the shared layers are proven reusable — no features.
- **One branch per day off `development`.** Cut `dayN-<slug>` from `development`, merge back green at day's end, start the next day fresh. Author as `habib-153`, no co-author trailers ([HANDOFF.md](HANDOFF.md)).

## If the week slips (cut order)

Cut from the bottom up, in this order, to protect a shippable app:
1. Google/Apple social (ship phone + email; add social in a fast-follow) — but only if Apple isn't already in a submitted build.
2. Vending live (keep it demo-only; it's the least launch-critical revenue path week one).
3. Tournaments/cups live (demo-only).
Never cut: auth, profiles, turfs/booking, wallet top-up, and the two-mode contract.

## Explicitly later (post-week)

Web app features · Google Calendar turf sync (`/api/calendar/sync`) · cron jobs (`/api/jobs/*`, referenced in `.env.example` but not built) · real hardware firmware run · read replicas / advanced scaling (only when metrics demand).
