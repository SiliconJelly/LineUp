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

## Status

| Day | State | What's left |
| --- | --- | --- |
| **1** | ✅ Done | — (Turborepo/workspaces/`packages/*` were later replaced by isolated per-project installs and the Express backend; see [MONOREPO.md](MONOREPO.md), ARCHITECTURE ADRs #5–#7) |
| **2** | 🟡 Code done, **hosted database done, providers not yet** | Migration 008 (role set once, identity linking), RLS, 12 new `test:db` auth cases (166 green), local auth config, and the backend auth module for all four methods. The hosted project (`tawntsqnrfdphflprwpn`) now runs migrations 001–008, and email sign-in → onboarding → role lock → identity sync → sign-out passed through `/api/auth` against it (2026-11-22). **Incomplete:** the phone, Google and Apple providers, which need your credentials (steps 2–3 below). |
| **3** | 🟡 App done, **not yet run on a device against hosted** | The app signs in by phone, email (sign in / new account / confirm-your-email), Google and Apple, all through `/api/auth`. It works in demo mode too. Onboarding writes the profile through `POST /api/auth/onboarding`. The account screens show the ways to sign in and can add an email to the same account. **Incomplete:** the first end-to-end run on a device build against hosted Supabase. |
| **4** | 🟡 Code done, **verified on hosted through the API; not yet on a device** | All app data now goes through the backend (ADR #8): `GET /api/world` replaces the ~35 direct queries, and new modules `identity`, `turfs`, `matchmaking`, `games`, `shop`, `wallet` carry every write. `npm run smoke:hosted` (73 checks) passes against `tawntsqnrfdphflprwpn`: sign in, onboard all three roles, list and verify a turf, book, mark paid, put a referee on it, members, KYC uploads, host and join a lobby, connect, chat **with the realtime signal arriving**, the referee console (create, retry, restart), result submit, QR top-up, card photo. It fixed four bugs (see [HANDOFF.md](HANDOFF.md#first-end-to-end-against-hosted-supabase)). **Incomplete:** the same flows on a device build, which waits on the Day 3 dev build. |

### Waiting on hosted Supabase (Days 2–3, do together once the env is in)

Where each credential comes from, step by step: [AUTH-SETUP.md](AUTH-SETUP.md).

1. ✅ Hosted project `tawntsqnrfdphflprwpn`: migrations 001–008 applied (2026-11-22, by SQL Editor, after wiping an unrelated older schema). Demo data loaded **without the drinks-machine keys** (10 turfs, 90 items, 7 referees, 11 machines that can't vend), and the CLI's migration history records 001–008. From now on, new migrations go out with `npx supabase link` + `npx supabase db push`.
2. Auth → Providers. **Phone:** an SMS provider (Twilio or a BD gateway) with rate limits. **Email:** confirmations on; Site URL plus redirect allowlist (`lineup://`, the web callback). **Google:** add the Web, iOS and Android client ids (Web first), and turn on *Skip nonce check* (the iOS Google SDK adds its own nonce). **Apple:** add the bundle id `com.siliconjelly.lineup` (plus `host.exp.Exponent` to test in Expo Go).
3. Env. ✅ `backend/.env` and `apps/mobile/.env.local` (Supabase URL and keys). Still to add: the Google ids, and the EAS `development` environment. App (`apps/mobile/.env.local`, EAS env): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_API_BASE`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. Backend (`backend/.env`): the Supabase URL and keys.
4. Make a development build (`eas build --profile development`); Google needs one, it isn't in Expo Go.
5. On a device, run each method: new user → onboarding → role home. Add an email to a phone account and check it stays one profile. Sign out, and check the session and realtime are cleared.
6. Write every first-run fix into the auth PR ([HANDOFF.md](HANDOFF.md#first-end-to-end-against-hosted-supabase)).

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
