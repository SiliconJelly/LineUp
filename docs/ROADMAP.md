# 7-day roadmap

Goal: a launch-ready **mobile app on a live Supabase backend**, auth-first. Web is explicitly **out of scope** this week (scaffolded only). This plan is aggressive; the ordering protects the critical path (foundation → auth → core live → money → hardening) so that if a day slips, what ships is still coherent.

Owners: **BE** = backend/SQL, **APP** = mobile, **FS** = either/shared. Fill names in [HANDOFF.md](HANDOFF.md).

| Day | Theme | Work | Owner | Done when |
| --- | --- | --- | --- | --- |
| **1** | Foundation | Turborepo + npm workspaces; move app → `apps/mobile`; extract Supabase → `backend/`; create `packages/{shared,sdk,theme,config}`; move design tokens to `packages/theme`; CI green at root. See [MONOREPO.md](MONOREPO.md). | FS | `npm run check` green from root; app still runs in demo mode |
| **2** | Auth — backend | Finalize `profiles`/role/KYC schema for multi-method auth + identity linking; RLS; configure Supabase Auth (phone, email, Google, Apple) on a hosted project; `packages/sdk/src/auth.ts`; new `test:db` auth cases. | BE | All four methods configured on hosted project; `test:db` green with auth cases |
| **3** | Auth — app | Wire mobile to `sdk.auth` for all four methods; onboarding→role; guards; session persistence; **first end-to-end run against hosted Supabase**. | APP | New user signs in by each method on a device build, reaches role home |
| **4** | Core data live | Run existing features against hosted Supabase: turfs/slots/map, matchmaking/lobbies/chat, games/stats, memberships. Fix `map.ts`/`sync.ts`/`load.ts` bugs surfaced by real data; realtime channels. | FS | A player can find a game, book, and see live updates on hosted backend |
| **5** | Money + vending live | SSLCommerz initiate/verify/IPN (replaced EPS, ADR #9), bKash direct checkout, Bangla QR settlement; wallet top-up + points; IoT poll/command/settle Edge Functions; `machine:sim` against hosted server; idempotency on money paths. | BE+APP | A top-up and a vend complete end-to-end with `LINEUP_DEV_SETTLE`; no double-credit on retry |
| **6** | Hardening | Error/empty/offline states; rate limits (OTP, payments); indexes on hot paths + `explain analyze`; accessibility + reduced-motion pass; observability (edge logs, `jobs` last-run); QA bug bash. | FS | Hot queries indexed; QA checklist clear; no P0/P1 open |
| **7** | Beta + buffer | EAS production build (iOS + Android); store assets/metadata ([docs/LAUNCH.md](LAUNCH.md)); TestFlight/internal track; final bug bash; **buffer for slippage**. | FS | Signed builds uploaded to both stores' test tracks |

## Status

| Day | State | What's left |
| --- | --- | --- |
| **1** | ✅ Done | — (Turborepo/workspaces/`packages/*` were later replaced by isolated per-project installs and the Express backend; see [MONOREPO.md](MONOREPO.md), ARCHITECTURE ADRs #5–#7) |
| **2** | 🟡 Code done, **hosted database done, providers not yet** | Migration 008 (role set once, identity linking), RLS, 12 new `test:db` auth cases (166 green), local auth config, and the backend auth module for all four methods. The hosted project (`tawntsqnrfdphflprwpn`) now runs migrations 001–008, and email sign-in → onboarding → role lock → identity sync → sign-out passed through `/api/auth` against it (2026-11-22). **Incomplete:** the phone, Google and Apple providers, which need your credentials (steps 2–3 below). |
| **3** | 🟡 App done, **not yet run on a device against hosted** | The app signs in by phone, email (sign in / new account / confirm-your-email), Google and Apple, all through `/api/auth`. It works in demo mode too. Onboarding writes the profile through `POST /api/auth/onboarding`. The account screens show the ways to sign in and can add an email to the same account. **Incomplete:** the first end-to-end run on a device build against hosted Supabase. |
| **4** | 🟡 Code done, **verified on hosted through the API; not yet on a device** | All app data now goes through the backend (ADR #8): `GET /api/world` replaces the ~35 direct queries, and new modules `identity`, `turfs`, `matchmaking`, `games`, `shop`, `wallet` carry every write. `npm run smoke:hosted` (73 checks) passes against `tawntsqnrfdphflprwpn`: sign in, onboard all three roles, list and verify a turf, book, mark paid, put a referee on it, members, KYC uploads, host and join a lobby, connect, chat **with the realtime signal arriving**, the referee console (create, retry, restart), result submit, QR top-up, card photo. It fixed four bugs (see [HANDOFF.md](HANDOFF.md#first-end-to-end-against-hosted-supabase)). **Incomplete:** the same flows on a device build, which waits on the Day 3 dev build. |
| **5** | 🟡 Code done, **verified on hosted in test mode; real gateways not yet** | Three gateways (ADR #9): SSLCommerz's checkout, bKash's own tokenized checkout, and Bangla QR for points top-ups and the drinks machines, settled by the acquirer's signed notification. Each payment records its gateway and only that gateway's confirmation settles it (SQL). Unit-tested against SSLCommerz's and bKash's documented answers (`test:api` 48); `test:db` 181. Migration 009 is on hosted (2026-11-22, SQL Editor). `npm run smoke:hosted` (141 checks, twice) passes against `tawntsqnrfdphflprwpn`: top-ups settle once however often they're confirmed (dev switch, checkout test mode, signed QR notification, bKash test mode); QR notifications with the wrong secret, too old, the wrong amount, for another gateway's payment or an unknown reference are refused; desk payment from points; a full vend on a throwaway machine paid by its Bangla QR (pair, restock, signed polls, drop, events replayed through a phone, forged event refused); a jam refunded once; a late payment kept as points; a fault stops sales. Against SSLCommerz's real sandbox (2026-11-23, `npm run sandbox:gateways`, 10 checks): a real checkout opens, its status check says not paid, and a forged IPN or success return settles nothing. **Incomplete:** paying a sandbox checkout in a browser (`sandbox:gateways -- --yes --pay`), bKash's sandbox (its keys in `backend/.env` are incomplete), and a Bangla QR acquirer and its adapter (see Do later).
| **6** | 🟡 Code done, **hosted needs migration 010** | Measured, then fixed: `npm run bench:db` runs the world's hot queries under RLS at a year's scale (30k bookings, 182k booking players, 69k payments). A player's bookings went 436 → 14 ms, an owner's booking players 674 → 49 ms, payments 110 → 0.1 ms, and vend settlement no longer reads all of `shop_orders`. Migration 010: an index for every foreign key (`test:db` now fails without one) and `visible_bookings`/`visible_booking_players`, proved equal to what RLS shows each kind of user (`test:db` 203). The server checks tokens against the project's JWKS (0.4 ms instead of a ~100 ms Supabase Auth call, ADR #10). Rate limits count per person and per phone/email (OTP: 3 per number), with per-IP flood ceilings only, because of carrier NAT; the data modules got a ceiling. Request logs no longer contain bearer tokens; each request has an id, echoed in 5xx bodies; unexpected errors never show their internals (`test:api` 60). The app says “Not up to date” with the reason and Try again when a load fails (before, screens looked empty), retries by itself, and API calls give up after 20 s. Reduced motion: the meet card, toast and sheets; Reanimated 4.7 already follows the system setting. **Incomplete:** migration 010 on hosted, then `smoke:hosted`; a VoiceOver/TalkBack pass and QA bug bash on a device build; `jobs` last-run waits on cron (post-week).

### Waiting on hosted Supabase (Days 2–3, do together once the env is in)

Where each credential comes from, step by step: [AUTH-SETUP.md](AUTH-SETUP.md).

1. ✅ Hosted project `tawntsqnrfdphflprwpn`: migrations 001–008 applied (2026-11-22, by SQL Editor, after wiping an unrelated older schema). Demo data loaded **without the drinks-machine keys** (10 turfs, 90 items, 7 referees, 11 machines that can't vend), and the CLI's migration history records 001–008. From now on, new migrations go out with `npx supabase link` + `npx supabase db push`.
2. Auth → Providers. **Phone:** an SMS provider (Twilio or a BD gateway) with rate limits. **Email:** confirmations on; Site URL plus redirect allowlist (`lineup://`, the web callback). **Google:** add the Web, iOS and Android client ids (Web first), and turn on *Skip nonce check* (the iOS Google SDK adds its own nonce). **Apple:** add the bundle id `com.siliconjelly.lineup` (plus `host.exp.Exponent` to test in Expo Go).
3. Env. ✅ `backend/.env` and `apps/mobile/.env.local` (Supabase URL and keys). Still to add: the Google ids, and the EAS `development` environment. App (`apps/mobile/.env.local`, EAS env): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_API_BASE`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. Backend (`backend/.env`): the Supabase URL and keys.
4. Make a development build (`eas build --profile development`); Google needs one, it isn't in Expo Go.
5. On a device, run each method: new user → onboarding → role home. Add an email to a phone account and check it stays one profile. Sign out, and check the session and realtime are cleared.
6. Write every first-run fix into the auth PR ([HANDOFF.md](HANDOFF.md#first-end-to-end-against-hosted-supabase)).

## Do later (parked, not forgotten)

Each waits on a credential or a device, not on code. When it arrives, do the item, then update its Day row above.

- [ ] **Google and Apple sign-in, tested end to end** (Days 2–3). Code is done in the app and `/api/auth`. Waits on the Google client ids (Web, iOS, Android) and the Apple bundle id in the Supabase dashboard, then a development build. Steps: "Waiting on hosted Supabase" above, items 2–5, and [AUTH-SETUP.md](AUTH-SETUP.md).
- [ ] **Phone sign-in on hosted** (Day 2). Waits on an SMS provider in the dashboard.
- [ ] **A device run of Days 3–5** on a development build: each sign-in method, booking, a lobby, a top-up, a vend.
- [ ] **SSLCommerz sandbox payment** (Day 5). Store credentials are in `backend/.env` and the automatic sandbox checks pass. Left: `npm run sandbox:gateways -- --yes --pay`, pay the printed link with SSLCommerz's test card, and it checks the top-up is credited once. With `PUBLIC_URL` on localhost the browser return settles it; to check the IPN too, set an https `PUBLIC_URL` (a tunnel to port 8080).
- [x] **Migration 009 on hosted** (2026-11-22, SQL Editor). The CLI's migration history doesn't record it yet: before the next `db push`, run `npx supabase migration repair --status applied 20261122000009`.
- [ ] **Migration 010 on hosted** (Day 6). Paste `backend/supabase/migrations/20261122000010_hot_paths.sql` into the SQL Editor (or, after the repair above, `npx supabase link` + `npx supabase db push`), then `npm run smoke:hosted -- --yes`. Until then the new server's `/api/world` fails on hosted (smoke:hosted stops and says so). Deploy order: database first, then the server.
- [ ] **bKash sandbox payment** (Day 5; the bKash option may be kept or dropped once terms are final). Sandbox credentials from bKash in `backend/.env` (`BKASH_*`), an https `PUBLIC_URL`, then pay a top-up with bKash's sandbox wallet. Confirm whether `Authorization` is the bare token or `Bearer` (`BKASH_AUTH_BEARER`).
- [ ] **Bangla QR acquirer** (points top-ups and drinks machines). Pick the acquiring bank or wallet; put its network id and merchant account in env; write its adapter: turn its notification (or a poll of its transaction search, for acquirers like bKash whose QR notification doesn't carry our reference) into a signed `POST /api/payments/banglaqr/notify`. Until then production refuses to show a QR it can't settle.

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
