# v1 launch: phases, API hookup, production tests

The working plan for taking LineUp from "passes its tests" to **v1.0.0 in the App Store and Play Store**. It follows the founder's plan, [LineUp v1 — Launch & De-risk Plan](https://claude.ai/artifact/4KBQNBxdFvWPCaajsXGFVA). If the two disagree, the founder's plan wins: update this file to match.

Four phases. Each ends at a **gate**, and the next phase starts only after the founder signs the gate off in writing. Work happens on `development` as usual ([HANDOFF.md](HANDOFF.md)). Everything ships as **1.0.0**: EAS bumps only the build number (`autoIncrement`, `appVersionSource: remote`).

## Where it stands (checked 2026-11-27)

| Area | State | Next |
| --- | --- | --- |
| Code checks | `npm run check` green: typecheck, lint, `test:db` 312, `test:iot` 27, `test:api` 83, firmware | Keep it green |
| Expo | SDK 58 packages aligned (`expo-doctor` 20/20). EAS project linked: owner `lineup-team`, id `79f7cbc3-6965-42f5-846c-2aa52bb16d8e` | EAS environments (1.7) |
| Database | One Supabase project, LineUp-01 (`tawntsqnrfdphflprwpn`), with migrations 001–012 pasted in by SQL Editor. The CLI history records only 001–008 | Repair history (1.2); separate prod (1.1) |
| Security | The founder's advisor run found 9 `SECURITY DEFINER` functions callable without sign-in and 6 without a fixed `search_path` | Lock down (1.3) |
| Product rules | Master still has memberships, cups and owner-editable prices; `founder/booking-v2` removes them | Port (1.4) |
| API server | Ready, not deployed; jobs not scheduled | Deploy (1.6) |
| Money | SSLCommerz, bKash and Bangla QR built; test mode only; no off switch | Kill switch (1.5), sandbox (2.4) |
| Devices | Never run on a phone | Phase 2 |
| Stores | No Apple Developer or Play Console account yet | Founder (see "Founder's list") |

`npm run smoke:hosted` and the Supabase advisors were **not** re-run on 2026-11-27. Run them first in Phase 1.

## Phase 1: Lock it down (current)

**1.1 Separate production.** The founder creates a Supabase project **LineUp-prod** and invites Habibur. LineUp-01 stays as **staging**. Smoke tests, seeds and SQL Editor pastes only ever touch staging.

**1.2 Repair the migration history on staging,** then use only `db push` from here on:

```bash
npx supabase link --project-ref tawntsqnrfdphflprwpn --workdir backend/supabase
npx supabase migration list --workdir backend/supabase
# For each migration that is on the database but not in the history (expected: 009–012):
npx supabase migration repair --status applied 20261122000009 20261122000010 20261123000011 20261123000012 --workdir backend/supabase
npx supabase migration list --workdir backend/supabase   # local and remote now match
```

On **LineUp-prod**, link it and run `npx supabase db push --workdir backend/supabase`, so it gets 001–012 from clean. Never load `seed.sql` there.

**1.3 Close the open database functions.** Run the advisors on staging (Dashboard → Advisors → Security). Then write migration `013_lockdown`:
- `revoke execute … from anon` on every `security definer` function a signed-out person shouldn't call;
- `set search_path = ''` (or `public`) on each function the advisor names;
- check every money function looks at the caller (`auth.uid()`) before it moves anything.

Add a `test:db` check that fails when a `security definer` function is executable by `anon` (unless it's on an allowlist). Push to staging and re-run the advisors until money paths show no warnings.

**1.4 Port the founder's product rules** from `founder/booking-v2`. That branch uses the old single-app layout (`src/`, `supabase/`), so port it by hand into `apps/mobile` and `backend/`. Don't merge it.
- Fixed slot rate card (1 h, 1.5 h, 2 h) agreed with LineUp. Owners can't edit prices.
- No turf memberships: remove the screens, store actions, API routes and tables, in a new migration.
- Cups and tournaments removed, as on that branch.
- Money rules: the owner keeps 100%; a ৳50 cut on team cancellations made 48 h or more ahead; solo players are never refunded on cancel.

Each removal works in demo and live modes, and keeps `test:db` green with checks for the new rules. The founder approves the result on a staging build.

**1.5 Money off-switch.** There's no such flag today. Add a server env var, for example `PAYMENTS_ENABLED=false`. With it off, every `initiate` refuses with plain words ("Payments are paused. Try again later."), while confirmations, refunds and `reconcile` keep working so money already in flight still lands. Cover it in `test:api`.

**1.6 Deploy the API to staging and schedule its jobs.** Follow [backend/AGENTS.md → Deploying the API](../backend/AGENTS.md#deploying-the-api) (Vercel or any Node 22 host):
- set the server env from the table below, with `NODE_ENV=production`, an https `PUBLIC_URL` and a fresh `CRON_SECRET` (`openssl rand -hex 32`);
- `GET /health` must say `database: true` and `jobs: true`;
- schedule `tick`, `refunds` and `reconcile` with pg_cron ([Scheduled jobs](../backend/AGENTS.md#scheduled-jobs)), then check `GET /api/jobs` shows each one running.

**1.7 EAS environments.** Set the app's variables per environment (`npx eas-cli@latest env:create`, or the expo.dev dashboard). `development` and `preview` point at staging. `production` points at LineUp-prod and the production API, and is set up in Phase 3.

**Gate 1 evidence:**
- `npm run check` output;
- `npm run smoke:hosted -- --yes` green against staging;
- the advisor report showing no security warnings on money paths;
- `supabase migration list` matching on staging and prod;
- the staging API URL with `/health` and `/api/jobs`;
- a short list of what changed.

## Phase 2: Run on real phones

**2.1 Development builds** (no store account needed for Android):

```bash
npx eas-cli@latest build -p android --profile development
npx eas-cli@latest build -p ios --profile development      # needs the Apple Developer account
npx eas-cli@latest device:create                             # register each test iPhone first
```

**2.2 Phone sign-in.**
- The founder picks an SMS provider. Habibur connects it in Supabase → Authentication (Twilio, or a Bangladeshi gateway through the Send SMS hook).
- Turn on rate limits.
- Add a fixed reviewer test number and code for App Review.

**2.3 Google and Apple sign-in.**
- Credentials: [SOCIAL-CREDENTIALS.md](SOCIAL-CREDENTIALS.md). Supabase provider settings: [AUTH-SETUP.md](AUTH-SETUP.md).
- App env: `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`.
- Supabase settings:
  - Google gets the Web client id and secret. Add the iOS and Android ids under Authorized Client IDs, and turn on *Skip nonce check*.
  - Apple gets `com.siliconjelly.lineup`.

**2.4 Sandbox payments, each with a refund:**

```bash
npm run sandbox:gateways -- --yes          # automatic checks against SSLCommerz's sandbox
npm run sandbox:gateways -- --yes --pay    # prints a checkout link: pay with the test card, checks it's credited once
```

Then do the same with bKash's sandbox wallet. The `BKASH_*` sandbox keys go in `backend/.env`. Confirm the `Authorization` header style (`BKASH_AUTH_BEARER`).

**2.5 Crash reporting.**
- Add a crash reporter that works with SDK 58 and EAS Update source maps; Sentry is the usual choice.
- Check the SDK 58 docs before installing, and install with `npx expo install`.
- It must not log tokens, phone numbers or payment references.

**2.6 Walk every flow on both phones.** Start from the [checklist below](#flow-checklist-both-phones).

**Gate 2 evidence:**
- the flow checklist ticked on both phones;
- screen recordings of a sign-in, a booking and a sandbox payment with its refund;
- crash reporter receiving a test crash;
- **feature freeze starts.**

## Phase 3: Closed beta with real users

- TestFlight (external testers) and the Play **closed testing** track: 12 or more testers at 2 or 3 real turfs, for at least 14 days. A new personal Play account needs that before it can publish.
- Production build on LineUp-prod: `npx eas-cli@latest build --profile production`, then `npx eas-cli@latest submit`. Put the App Store Connect app id in `eas.json` (`ascAppId`).
- Real payments in small amounts. Before inviting testers, make one ৳10 payment per gateway and refund it.
- Fix only what testers find. JavaScript-only fixes go out with `npx eas-cli@latest update` to the beta channel; anything native needs a new build.
- Every day: payments, owner statements and gateway reports agree to the taka. Refunds go through the gateway, never by editing the database.
- Turn on branch protection on `master` at this gate: pull request plus a green `npm run check`.

**Gate 3:** 7 days in a row with no crash and no money bug; branch protection on.

## Phase 4: Store release, v1.0.0

- Submit to App Store review and Play production.
- Staged rollout: App Store phased release; Play at 20%, then 100%.
- Every day, watch crashes, refunds, gateway disputes and store reviews.

**Gate 4:** both stores approve, and the first 2 weeks are stable. Then plan v1.1.

**Vending:** it stays off in v1 unless a Bangla QR acquirer and one machine tested on real hardware are ready by Gate 2.

## Plugging in the APIs

Server values go in `backend/.env` locally and in the API host's env when deployed. App values go in `apps/mobile/.env.local` locally and in EAS environments for builds. **Never** give a server value an `EXPO_PUBLIC_` name: everything with that prefix ends up inside the app.

| Service | Variables | Where | Where it comes from | How to test it |
| --- | --- | --- | --- | --- |
| Supabase (per project) | `SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (server only) | Server | Dashboard → Settings → API keys | `GET /health`, `smoke:hosted` (staging only) |
| Supabase (app) | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_API_BASE` | App / EAS | Same project; the deployed API URL | App opens in live mode, signs in |
| SMS | Provider keys | Supabase → Authentication | Founder's SMS account | OTP arrives on a real number |
| Google sign-in | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`; web secret in Supabase | App / EAS + Supabase | [SOCIAL-CREDENTIALS.md](SOCIAL-CREDENTIALS.md) | Sign in on both phones |
| Apple sign-in | Bundle id in Supabase's Apple provider | Supabase | Apple Developer (capability on the App ID) | Sign in on iPhone |
| SSLCommerz | `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX` (`false` only on prod), `PUBLIC_URL` | Server | Sandbox: developer.sslcommerz.com; live: merchant onboarding | `sandbox:gateways -- --yes --pay` |
| bKash | `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD`, `BKASH_BASE_URL`, `BKASH_AUTH_BEARER` | Server | bKash merchant onboarding | Sandbox top-up + refund |
| Bangla QR | `BANGLA_QR_NETWORK`, `BANGLA_QR_MERCHANT_ACCOUNT`, `BANGLA_QR_WEBHOOK_SECRET`; app `EXPO_PUBLIC_BANGLA_QR_NETWORK` | Server + App | The acquiring bank | Needs an adapter to the signed `POST /api/payments/banglaqr/notify` |
| Jobs | `CRON_SECRET` | Server + Supabase Vault | `openssl rand -hex 32`, one per environment | `GET /api/jobs` |
| Never in production | `LINEUP_DEV_SETTLE` | — | — | Ignored when `NODE_ENV=production`; keep it empty anyway |

The founder keeps the master copy of every secret in a password manager. Live payment keys are entered only into the production server env.

## Production-readiness tests

| What | Command | Run on | When |
| --- | --- | --- | --- |
| Everything CI runs | `npm run check` | Local / CI | Every change |
| Hot queries at a year's scale | `npm run bench:db` | Local (PGlite) | After any migration |
| Whole live path, throwaway accounts | `npm run smoke:hosted -- --yes` | **Staging only** | After every deploy or migration |
| Jobs once, or their status | `npm run jobs -- --status` / `npm run jobs -- --yes tick` | Staging | After scheduling |
| Real gateway sandboxes | `npm run sandbox:gateways -- --yes [--pay]` | Staging keys | Phase 2 |
| Drinks machine without hardware | `npm run machine:sim` | Local | Before hardware |
| Expo config and package versions | `cd apps/mobile && npx expo-doctor` | Local | Before every build |
| Server up | `curl https://<api>/health` | Staging, then prod | After each deploy |
| Security advisors | Supabase Dashboard → Advisors | Staging + prod | Each gate |

### Flow checklist (both phones)

- [ ] Sign in by phone OTP, Google and Apple; onboarding picks a role; sign out clears the session
- [ ] Player: browse turfs, see free slots, book, pay, show the pass, owner scans it in
- [ ] Split a slot: pay a share, another player requests, the booker approves, it fills. Not filled in 48 h: everyone refunded once
- [ ] Play now: swipe open games, request to join, the booker approves or declines
- [ ] Open games: host, invite, join, leave; chat one-to-one and as a team, live
- [ ] Match result: confirm, vote best player, stats show on the player card
- [ ] Wallet: top up through each gateway's sandbox, pay with points, balance right after a refund
- [ ] Owner: list a turf, see bookings and the schedule, record a cash payment, see statements, upload KYC documents
- [ ] Safety: block and report a user; account deletion in Me → Settings deletes on the server
- [ ] Offline: airplane mode shows "Not up to date" with Try again, and recovers
- [ ] Accessibility: VoiceOver and TalkBack read the main screens; reduced motion respected

## Founder's list (accounts only the founder can open)

| Needed for | Item |
| --- | --- |
| Phase 1 | Supabase **LineUp-prod** project; a domain or subdomain for the API's `PUBLIC_URL` |
| Phase 2 | Apple Developer Program (USD 99/yr); an SMS provider; Google Cloud OAuth clients ([SOCIAL-CREDENTIALS.md](SOCIAL-CREDENTIALS.md)); SSLCommerz and bKash sandbox stores |
| Phase 3 | Google Play Console (USD 25); App Store Connect app; live SSLCommerz and bKash merchant accounts; real support email and company details in `apps/mobile/src/data/legal.ts`; privacy policy and terms at public URLs |
| If vending ships | A Bangla QR acquiring bank; one machine unit for hardware tests |
