# Production plan: v1.0 demo first, then stores and lineup.ae.org

Updated 2026-11-20 to follow the founder's **LineUp v1.0 Three-Phase Engineering Roadmap** (PDF, 20 Nov 2026).
The roadmap sets the order: prove the full Dhaka turf demo on a live Supabase backend in three gated phases,
then publish to the stores and build the desktop site. Feature-level gaps stay in [BACKEND_PLAN.md](BACKEND_PLAN.md).

**North star (from the roadmap):** a player books a Dhaka turf, the organizer sees it, the player buys a Red Bull
through an approved cashless checkout, the machine drops one can, and the organizer sees the correct commission.

**Gates:** each phase stops for the founder's manual approval. No phase starts on its own.

## 1. Verified baseline (checked directly, 2026-11-20)

The roadmap lists these as "reported, not yet verified". They were checked against the repo and the Supabase
project on 20 Nov:

| Item | Verified state |
|---|---|
| DB tests (PGlite) | 299/299 pass (`npm run test:db`) |
| IoT protocol tests | 26/26 pass (`npm run test:iot`) |
| Firmware native tests | all pass (`npm run test:firmware`) |
| Typecheck, lint, `expo-doctor` | clean (Expo packages bumped to SDK 58 versions) |
| Supabase `imrhnxapyorhwwukpihq` migrations | 2 of 13 applied (`schema`, `security`) |
| Edge Functions deployed | none |
| Security advisor | 14 SECURITY DEFINER helpers callable by `anon` and `authenticated`. Migration 3 (`functions.sql:847`) revokes execute on all public functions, so applying it should clear this. Re-run the advisor afterwards to confirm. |
| App backend switch | `backendEnabled` is all-or-nothing from env vars; no per-request fallback to fixtures was found in `src/backend/load.ts`. Live lines in `.env.local` are commented out today. |

## 2. Roadmap vs repo: what exists, what differs

| Roadmap asks for | Repo today | Action |
|---|---|---|
| Exclusive slot claims in a transaction | `bookings_one_per_slot` unique index, `hold_slot` RPC with row locks, 90-minute overlap test | Keep. Add a **remote** two-client race test against staging. |
| `turf_slots` / availability rules / exceptions | `turfs` hours, `turf_blocks`, `turf_calendars` | Audit against the roadmap; add date-specific exceptions and an `origin` + actor on manual reservations if missing. |
| matches / lineup members / invites | `bookings`, `booking_players`, `booking_invites`, `games` | Audit invite tokens: stored as a digest, expiry, revocation, idempotent accept. |
| Phase 1 is not a payment launch | Booking v2 expects each share paid through EPS | Add a staging-only `reservation_kind = 'demo'` (or payment state `not_applicable_demo`) so bookings confirm without money and never count as revenue. |
| Visible staging label, no silent fixtures | Env switch only; no badge | Add a "STAGING" badge when the URL isn't production; make a failed backend call show an error, never demo data. |
| `turf_staff`, venue-scoped owner access | `turf_staff`, `is_turf_staff`, RLS policies | Add RLS denial tests: an owner of turf A reads nothing from turf B. |
| Owner dashboard: Timeslots, Finances, Drinks | `owner/index`, `schedule`, `members`, `statements`, `account` | Keep the screens and arrange them as the three sections. Finance must separate **booked value, collected, outstanding, refunds, net**. |
| Commission rules and ledger (`pending → earned → payable → paid`, reversals) | **Missing** (no commission tables) | New migration: `commission_rules` (per machine, turf and date; rate, base, rounding, refund treatment) and immutable `commission_entries` with linked reversals. |
| Simulated vending sales (`source = simulated`) | `scripts/vm-sim.mjs` simulator; `shop_orders` has no source column | Add `source` (`simulated` / `verified`); keep simulated rows out of every settlement view. |
| Vending order states with an audit trail | `shop_orders.status`: awaiting_payment, paid, dispensing, dispensed, failed, cancelled…; `vend_events` log | Map to the roadmap states instead of renaming. Add `payment_verifying`, `dispense_authorized`, `expired`, `refund_pending`, `refunded` where missing, plus a trigger that allows only legal transitions. |
| bKash checkout or SSLCOMMERZ (fallback) | **EPS** + Bangla QR shown on the machine screen (`src/server/eps.ts`, `src/payments/*`) | **Decided 2026-11-20: SSLCOMMERZ is primary** on the current merchant account (section 2a). EPS code stays until SSLCOMMERZ passes tests, then is retired. |
| Distinct key per device, no shared default | `main.cpp:50` falls back to `sha256("lineup-dev:" + machineId)` when no key is provisioned. Anyone who knows the machine id can derive it. | **Fix before Phase 3.** Refuse to run without a provisioned key in release builds; keep the dev key only behind a debug build flag; add key rotation. |
| No double-vend after reboot | Nonce rotates before each drop (`main.cpp:263`) and is random on boot, so old tickets fail after a reboot | Satisfies the intent. Add a hardware test that reboots mid-vend. |
| BLE fallback only after server verification | Phone carries a server-signed ticket issued after payment settles | Matches. Document it in the evidence pack. |
| Machine idle ads screen | Screen shows the Bangla QR | New firmware work in Phase 3: idle ads → session → dispensing → thank-you/failure → idle. |
| Edge Functions for secrets, webhooks, IoT | Expo API routes (`src/app/api/*`) on EAS Hosting | Port to `supabase/functions/` one at a time. **Keep each route until its replacement passes tests** (roadmap rule). |

## 2a. Payments: SSLCOMMERZ primary, linked bKash (decided 2026-11-20)

| Money | Rail | Flow |
|---|---|---|
| Turf bookings and shares | **bKash tokenized checkout with agreement** | Player links bKash once in Me → Payments (agreement create → bKash PIN/OTP on bKash's page → `agreement_id` stored server-side). Later payments are created against that agreement; the player only confirms with PIN. Unlinked players get the normal one-off hosted checkout. |
| Vending machine drinks | **Bangla QR** via SSLCOMMERZ | Machine shows the order's Bangla QR (existing firmware flow); any wallet or bank app pays; server verifies before signing the dispense ticket. |
| Everything | **Server verification** | IPN callback **plus** SSLCOMMERZ validation API (`val_id`), checking amount, currency, `tran_id` and status before marking paid. Return pages are never proof. |

Adapter (`supabase/functions/_shared/payments/`): `sslcommerz` (hosted session, IPN, validation, refund API,
transaction query) and `bkash-tokenized` (grant/refresh token, agreement create/execute/query/cancel, payment
create/execute/query, refund). EPS stays behind the same interface until removed.

New schema: `payment_methods` (profile, provider `bkash`, `agreement_id` **stored server-only, never readable
by the client**, masked wallet number, status `active/cancelled`, created/cancelled timestamps), plus
`provider_tran_id`, `val_id`, `provider` on `payments`. Players can unlink (agreement cancel) from the app, and
account deletion cancels the agreement.

**When each rail is built.** Phase 1 has no real payments (roadmap rule). Phase 2 shows collected money as zero
or simulated. Phase 3 builds the vending Bangla QR rail, since it's in the v1.0 demo. bKash account linking for
bookings is built in Phase 3 only if merchant access exists by then; otherwise it moves to after v1.0, because
paid bookings aren't part of the v1.0 demo script.

**Flows end to end:**
- *Drinks:* LineUp camera scans the machine sticker → app shows products, stock and price → `vend-create-order`
  makes one idempotent pending order → SSLCOMMERZ issues the order's Bangla QR → the machine shows it (Wi-Fi, or
  carried by the phone over BLE) → the player scans it with any wallet or bank app → IPN arrives, server calls
  the validation API → `paid` → one signed dispense ticket → break-beam confirms → `dispensed` → commission entry.
- *Linking bKash:* Me → Payments → Link bKash → `payment-method-link` creates the agreement → bKash's own page
  takes the PIN and OTP → callback executes the agreement → `payment_methods` row stored with the masked number.
- *Paying a booking share:* `payment-initiate` creates a bKash payment against the stored agreement → the player
  confirms on bKash's page with their PIN → execute + query on the server → `paid`. With no linked account, the
  same function opens a one-off hosted checkout.

**Secrets (Edge Function secrets, never `EXPO_PUBLIC_`):** `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWD`,
`SSLCZ_SANDBOX`, `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD`, `BKASH_SANDBOX`. The
`EPS_*` entries in `.env.example` go when EPS is retired.

To confirm with SSLCOMMERZ before building: whether agreement-based bKash tokenization is offered **through
the SSLCOMMERZ account** or needs a **direct bKash PGW merchant** (bKash's Tokenized Checkout API is its own
product). Also confirm Bangla QR issuance and refund API access on the account. Until then, build against the
SSLCOMMERZ and bKash sandboxes.

## 3. Where code lives

```
supabase/migrations/   canonical schema + RLS (existing)
supabase/functions/    Edge Functions (new)
  _shared/               provider adapter, auth helpers, CORS, correlation ids
  booking-cancel         only if cancel rules need more than the existing RPC
  invite-accept          only if the existing RPC can't be made idempotent safely
  vend-create-order      idempotent pending sale
  payment-initiate / payment-callback / payment-verify   (SSLCOMMERZ IPN + validation, bKash execute + query)
  payment-method-link    bKash agreement create / execute / cancel
  iot-poll / iot-command / iot-ack
  vend-reconcile         lost callbacks, timeouts, stale orders (pg_cron + pg_net)
  commission-post        one entry or one reversal per sale
supabase/tests/        PGlite tests (existing) + remote staging and RLS denial tests (new)
packages/shared/       iot/protocol.ts, provider types (moved, re-exported from src/)
firmware/lineup-vend/  ESP32 firmware and tests (existing)
workers/cloud-run/     only if a job needs it (none planned for v1.0)
tests/e2e/             two-device and API flows
```

- Ordinary reads stay as direct Supabase queries under RLS. No Edge Function just to list turfs.
- Booking create/cancel stay as database RPCs: they're already transactional and tested. An Edge Function is
  added only where secrets, providers or orchestration need it.
- Each Edge Function checks the right caller: a user JWT, a per-device HMAC, the scheduler secret, or a verified
  provider callback.
- **No separate Node service for v1.0.** The earlier plan's `server/` directory is dropped. Cloud Run is used only
  if a concrete workload outgrows Edge Functions (section 6).

## 4. Phases and gates

### Phase 1: booking-first MVP on real Supabase (1–2 weeks)

1. **Audit and backup.** Record baseline tests. Create the new `lineup-staging` project (decided 2026-11-20;
   region Mumbai). `imrhnxapyorhwwukpihq` is left as it is and can become production later.
2. **Migrate staging.** Enable `pg_cron` and `pg_net`, then apply all 13 migrations in order. Re-run the security advisor; fix anything left.
   Regenerate the seed of real Dhaka turfs.
3. **Wire the app.** Staging URL and publishable key through EAS env (`eas env:create`), a STAGING badge, errors
   instead of fixtures.
4. **Booking without money.** Demo reservation kind; My Bookings after restart; cancellation restores the slot.
5. **Invites and realtime.** Idempotent invite accept; lineup updates live; full refresh after reconnect.
6. **Tests.** Existing suites, then remote ones: two-account race on one slot (exactly one wins), forbidden
   reads/writes rejected, forged/expired/reused invite rejected, reconnect, app restart.
7. **Hand over** the roadmap's artifacts: audit report, security/RLS report, test evidence, change manifest,
   open issues, and the 10-item founder checklist.

**Gate 1:** the founder checks it on a physical phone against staging and signs off.

### Phase 2: owner dashboard and financial truth (1–2 weeks, after Gate 1)

- Timeslots: today/week, open/booked/blocked, recurring hours, base price, maintenance block, safe concurrent edits.
- Finances: booked value, collected, outstanding, refunds, net. Collected stays zero or clearly simulated.
- Drinks: one simulated machine per pilot turf; `commission_rules` and `commission_entries`; simulated sales
  tagged and kept out of settlement views.
- Tests: owner scoping, owner-block vs player-booking race, ledger reconciles, reversal on refund.

**Gate 2:** the founder verifies realtime, permissions, reconciliation and mock labels.

### Phase 3: cashless smart vending (2–4 weeks, after Gate 2, plus merchant lead time)

- SSLCOMMERZ adapter and sandbox; Bangla QR for drinks; bKash account linking for bookings only if merchant
  access is ready (section 2a). **Start merchant outreach during Phase 1.**
- Drinks flow as in section 2a: LineUp scan → idempotent order → Bangla QR on the machine → IPN + validation API →
  one signed dispense ticket → break-beam confirmation → commission entry.
- Migration: `payment_methods` (agreement id unreadable by clients) and `provider`, `provider_tran_id`, `val_id`
  on `payments`, with unique constraints so a replayed IPN can't create a second payment.
- Firmware: provisioned per-device keys (remove the derived dev key from release builds), idle ads screen, jam
  and timeout handling, heartbeat telemetry.
- Hardware acceptance matrix from the roadmap, including 20 consecutive vends, callback/command replay, reboot
  mid-vend, cancelled payment (no motor movement).

**Release gate (v1.0 demo):** the 8-step Dhaka demo and the evidence package, approved by the founder and the
hardware lead.

### After v1.0 (separate approval; out of scope for the roadmap)

- **Stores.** Production Supabase, production EAS builds, real `ascAppId`, privacy labels and Play Data safety,
  reviewer account, push notifications (FCM + APNs), Sentry, backups with a test restore. Bookings and drinks
  are real-world services, so no in-app purchase is needed.
- **Desktop site at `lineup.ae.org`.** Same Expo codebase on EAS Hosting with a custom domain. Set `origin` on
  the expo-router plugin and `applinks:lineup.ae.org`, and serve the iOS and Android link-association files.
  Responsive breakpoints at 1024px and up: sidebar navigation, two-pane booking, wider owner tables,
  pre-rendered public turf pages. Confirm DNS control of the `.ae.org` subdomain.
- Features the roadmap marks out of scope stay built but flagged off for the demo: social login beyond one
  method, split payments, payouts, match analytics, rich statements.

## 5. Founder decisions needed

1. ~~Staging target~~ **Decided: new `lineup-staging` project.**
2. ~~Payment provider~~ **Decided: SSLCOMMERZ primary.** Still to confirm: the merchant entity (Persimmon Quest /
   BRAC Bank), and whether bKash tokenized agreements come through SSLCOMMERZ or need a direct bKash PGW merchant.
3. **Commission terms:** rate, base, rounding, refund treatment, who settles.
4. **Sign-in method for the demo:** one of Google, Apple, Facebook or phone OTP.
5. **Pilot turf and owner test account.**

## 6. Google Cloud: using the $300 / 90-day credit

The roadmap's rule applies: Supabase is the only transactional database, and Google Cloud is optional support.
No Firestore copy, no VMs, no Kubernetes. The credit expires 90 days after activation, so nothing should depend
on Google Cloud costing nothing.

| Use | Why it's justified | Expected cost |
|---|---|---|
| **Budget and alerts first** | Budget on the project with alerts at 25/50/90%; limited IAM (founder owner, one deployer service account) | free |
| Google Sign-In OAuth client | Needed if the demo uses Google sign-in | free |
| Firebase Cloud Messaging | Android push for `expo-notifications` (after v1.0) | free |
| Cloud Run job: staging load and race tests | Run 50–200 parallel clients against `hold_slot` and `vend-create-order` to prove the booking and idempotency invariants under real network latency | a few dollars |
| Cloud Run job + Cloud Scheduler: machine simulators | Run `vm-sim` for each pilot turf on a schedule to produce `source = simulated` sales for the Phase 2 dashboard | under $5/month |
| Cloud Monitoring uptime checks | Ping Edge Function health and alert when they fail | free tier |
| Not used | Cloud SQL, Firestore, GKE, Compute Engine VMs, Secret Manager (Supabase Vault and EAS env cover secrets) | — |

If nothing on this list is needed, leave the credit unused. Every workload above can move to Supabase or GitHub
Actions when the trial ends.

## 7. Test plan across phases

| Tier | Command or tool | When |
|---|---|---|
| Unit + protocol | `npm run test:iot`, `npm run test:firmware` | every push (CI) |
| Database (PGlite) | `npm run test:db` | every push (CI) |
| Remote staging + RLS denial | new `supabase/tests/remote.test.mjs` | every phase, before each gate |
| Edge Functions | `supabase functions serve` + request tests with mocked providers | Phase 1 onwards |
| Provider sandbox | live sandbox payments, callback replay | Phase 3 |
| Hardware in the loop | flashed ESP32-S3, the roadmap's acceptance matrix | Phase 3 |
| Real-device E2E | two physical phones, development build | each gate |

CI (GitHub Actions): typecheck, lint, DB, IoT and firmware tests on every push; secrets only in host stores;
a staging backup before any remote migration.
