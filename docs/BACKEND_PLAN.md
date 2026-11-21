# Backend and server plan: every feature working for real

Written 2026-11-17 from a read of the code, not from memory. "Built" means the SQL or route exists and the
PGlite suite covers it. It does **not** mean it has run against a real Supabase project, a real EPS account,
real Facebook, real SMS or real Google Calendar. None of those has ever been run. That is the biggest gap.

## 1. What "100% functional" means here

A feature is done when all five hold:

1. **Server-owned.** Every rule that matters (who can do it, price, limits, timing) lives in Postgres or an API
   route, never only in the app. The demo store is a fallback, not the source.
2. **Reachable.** The screen's action calls a server function that exists, and the server function has a caller.
3. **Tested.** A PGlite test for the rule, and for routes a handler test, plus one scripted run against a real
   Supabase project (`docs/DEMO.md` path 2).
4. **Fails safely.** Retries, double taps, a crashed phone and a late payment notification cannot double-charge,
   double-book or lose money.
5. **Observable.** When it breaks in production we find out from a log or an alert, not from a player.

## 2. Honest audit: what is wrong or missing today

These are real gaps found in the code, ordered by how much they block launch.

| # | Gap | Evidence | Effect |
|---|-----|----------|--------|
| 1 | **Nothing has run against live services.** | No Supabase project, EPS, Meta, SMS or Google credentials were ever used. | Every "works" claim is from PGlite or the demo. |
| 2 | ✅ **Fixed 2026-11-17.** ~~Owner and referee roles are matched by phone, but Facebook sign-in gives no phone.~~ Owners now confirm a number by SMS during sign-up; `sync_phone()` copies a number verified later to the profile and links the referee. | `claim_turf` compares `profiles.phone` to the turf's listed phone; `loadSession(phone)`; `begin(uid, '')` for Facebook users. | An owner who signs in with Facebook can never be auto-approved, and a referee is never linked. |
| 3 | ✅ **Fixed 2026-11-17.** ~~Legacy turf-page booking calls `book_slot`, which is now staff-only.~~ The turf page's button opens Book a pitch with the turf and hour picked. | `src/app/turf/[id].tsx:54` → `bookSlot` → `rpc('book_slot')`. | A player tapping Book on a turf page gets "not allowed". Two booking systems exist side by side. |
| 4 | **Legacy lobbies (Play tab, host, find) are a second booking model.** | `host_lobby`, `join_lobby`, `lobbies` still live. | Duplicate rules, duplicate bugs, confusing product. |
| 5 | **No server push notifications.** | Only local BLE notifications exist (`iot/notify`). No token table, no sender. | Nobody learns that a friend joined, a share is due, a game filled or a hold is about to lapse unless the app is open. |
| 6 | **Refunds are only a flag.** | `payments.refund_due = true`, set in 4 places; no job calls EPS to refund. | Cancelled or expired paid shares need a human and a bank portal. |
| 7 | **Owners are never paid out.** | `owner_kyc` stores payout account; no settlement table, no payout run. | The core owner promise (100% of bookings, through a clean bank trail) has no mechanism. |
| 8 | **Approvals have no console.** | `review_kyc`, `resolve_dispute`, `turf_claims`, `reports` have no caller. | Turf verification, disputed results and abuse reports pile up with nobody able to act. |
| 9 | **Scheduled jobs depend on `pg_cron`, which is optional.** | Migrations wrap `cron.schedule` in "if available". Calendar sync needs an external caller. | If cron is absent, holds never expire and solos never match. |
| 10 | **Tests cover SQL only.** | One PGlite file; no route tests, no CI workflow. | A broken API route or a bad migration ships unnoticed. |
| 11 | **No abuse controls on routes.** | No rate limit on `/api/*` or on OTP, invites or username probing. | Spam, SMS cost attacks, username scraping. |
| 12 | ✅ **Not a bug.** `claim_username` writes the username into `name` as well, so players never give a real name. Owners still give their legal name for verification. | Schema: `name text not null`; `finishOnboarding` still sends `name`. | Works only if onboarding keeps passing something; privacy promise ("only your username") is by convention. |
| 13 | ✅ **Not a bug.** Messages are written by the realtime client (`src/realtime/supabase.ts`, `chat.message`) under the "Members send as themselves" policy. | `sendMessage` is absent from `installBackend`. To verify whether the realtime client writes it. | Chat may only work in the demo. |
| 14 | **Referral and credit abuse is only partly closed.** | Identity hashes block same phone, email and Facebook id. Nothing stops a device farm or throwaway Facebook accounts. | ৳50 sign-up credit is farmable. |
| 15 | **Players can change their own `role`.** | `grant update (role, …) on public.profiles to authenticated`. | Harmless today (owner powers check `turf_staff`), but dangerous once an `admin` role exists. Revoke `role` from the update grant and set it only through server functions, before the admin console (3.14). |

## 3. Feature by feature: functions and acceptance

Legend: ✅ built and tested in PGlite · 🔶 built, needs work · ⬜ not built.

### 3.1 Accounts and identity

| Function | State | To do |
|---|---|---|
| Google / Facebook / Apple sign-in (`signInWith`, PKCE) | 🔶 client done | Configure the three providers in Supabase (Google Cloud OAuth client, Meta app, Apple Services ID); test the deep link `lineup://auth` on iOS and Android; handle cancel and expired code. Facebook asks only `public_profile` and `email` at sign-in. |
| Mandatory phone and email at sign-up | ✅ | Decided 2026-11-17. Onboarding asks for an email when the sign-in had none (code by email), then a mobile number (code by SMS), before anything else. The server refuses a profile without both (`profiles_need_contact`, `signup_needs`). Needs the Supabase "Change email" template to include `{{ .Token }}`. |
| Phone verification (`sendPhoneCode`, `confirmPhoneCode`, `verify_identity`) | 🔶 | Pick the SMS provider for Bangladesh; cost cap; per-number and per-device throttle; test numbers for App Review. |
| Username (`username_free`, `claim_username`) | ✅ | Reserve a blocklist (staff, offensive, impersonation); add rename rules (once per 30 days). |
| One person, one account (`claim_identity`, silent 3-day ban) | ✅ | Add a device attestation signal (App Attest / Play Integrity) to `identity_claims` to raise the cost of farming (gap 14). Keep it silent. |
| Account deletion (`delete_my_account`) | 🔶 | Confirm the cascade clears credits, friends, claims; keep hashed claims so deleting can't reset the ban or the sign-up credit. |
| Owner and referee role linking | ✅ | Gap 2, fixed: a phone step in owner sign-up, and `sync_phone()` after any later SMS check. |
| `profiles.name` | ✅ | Set to the username by `claim_username`. |

Acceptance: sign up by Facebook on a real phone, claim a username, verify a number, delete the account, try to
re-sign-up with the same number: banned silently, no welcome credit.

### 3.2 Book a pitch (squad games)

| Function | State | To do |
|---|---|---|
| `turf_availability`, `hold_slot`, `drop_booking`, `expire_holds` | ✅ | Prove no double hold under concurrent calls (two clients, one slot) in a real database; make the hold-end rule one documented function. |
| `join_booking`, `add_teammates`, `leave_booking`, `cancel_booking` | 🔶 | Rewrite `cancel_booking` to the decided policy (section 6): 48 hours or more before kick-off, every paid share is refunded minus ৳50 (a `management_fee` row per member); under 48 hours, no refund and the paid amount becomes reschedule credit. Both cases create a `reschedule_passes(team, turf, until, credit)` row valid for 30 days. Keep the 48-hour line and the ৳50 as turf-level settings with these defaults. |
| Rescheduling priority | ⬜ | `hold_slot` checks for a live pass: it applies the reschedule credit at that turf only. Priority: `turf_availability` hides a newly opened night from everyone without a live pass for its first 24 hours. The pass expires after 30 days; unused credit expires with it and stays in the turf's payout. |
| `share_quote`, `pay_share_with_credit`, `share_paid` | ✅ | Idempotency test: the same payment applied twice changes nothing. |
| Booking confirmed → calendar event + owner notice | 🔶 | Trigger the calendar write and a push on confirmation; today calendar sync is pulled by a route. |
| No-show handling | ⬜ | Decided: no refund for a player who doesn't come. Scanning the entry QR (3.16) records who arrived; anyone not scanned by the end of the game is a no-show and their reliability score drops. |
| Remove legacy `bookSlot` path | ✅ | Gap 3, fixed: the turf page opens `/book` with that turf and hour picked. `book_slot` stays for owner walk-ins. |

### 3.3 Payments (EPS)

| Function | State | To do |
|---|---|---|
| `initiate`, `return`, `ipn`, `verify` routes | 🔶 | Run against the EPS sandbox end to end. IPN is already treated as a hint and re-verified server side (good). |
| `start_payment`, `payment_quote`, `settle_payment`, `apply_payment` | ✅ | Add an idempotency key so a retried initiate can't create two pending payments. |
| Credits reserved at start, returned on failure | ✅ | Add expiry for credits stuck "reserved" if the user abandons checkout. |
| **Refund runner** | ⬜ | New: `refund_payment(payment_id)` server function, a route or job that finds `refund_due` rows, calls EPS refund, records `refunded_at` and the EPS reference, retries with backoff, alerts after N failures. Needs EPS to confirm a refund API for the merchant. |
| **Reconciliation** | ⬜ | Nightly job: pull EPS settled transactions, compare to `payments`, list mismatches (paid at EPS, pending here, or the reverse) in the admin console. |
| **Owner payouts** | ⬜ | New tables `payout_batches`, `payout_lines`; function `build_payout(turf, from, to)` = everything paid for completed bookings, minus refunds. The owner keeps 100%: no commission. LineUp's management fees (the ৳50 cancellation cuts, the only fee before v3) are booked to a separate LineUp ledger, never taken out of the owner's line. Admin approves, marks sent with a bank reference; the statements screen reads real data. |
| **Management fee ledger** | ⬜ | `fees(id, payment_id, booking_id, kind, amount, created_at)` so LineUp's income has its own trail, separate from turf money. Owner subscription billing is v3. |

Acceptance: pay a share in sandbox, kill the app mid-checkout, IPN still settles it; cancel the booking, the refund
reaches the sandbox account; the nightly reconciliation shows zero differences.

### 3.4 Kickoff (instant games)

| Function | State | To do |
|---|---|---|
| `request_solo`, `cancel_solo`, `match_solos` | ✅ | Matching fairness: oldest first within radius; test ties, the 30 km edge, same person twice. Add a solo timeout and a notice when a request expires unmatched. |
| `find_kickoff`, `kickoff_board`, `take_on_kickoff` | ✅ | The server must choose the turf (players never do): add a turf scoring rule (free slot, distance to both teams, price) and test it; handle "no turf free" with a clear result. |
| Kickoff credit (৳20 per solo added) | ✅ | Pay it when the game is **confirmed**, not on join, so a lapsed game can't leave credit behind. Check current behaviour. |
| Solo no-show / solo cancel | ⬜ | Decided: a solo's fee is never refunded. Still to build: the empty seat is offered to the next solo in range up to kick-off, and the reliability score drops. |
| Kickoff team cancellation | ⬜ | Same rule as squad teams (48 hours, ৳50 cut, rescheduling priority). The other side's team is refunded in full, because they did nothing wrong. |

### 3.5 Referral, sign-up bonus and credits

| Function | State | To do |
|---|---|---|
| Welcome ৳50, referral ৳50 at 10 friends | ✅ | The credits ledger is append-only; add an admin view and a nightly sanity query (balance = sum of rows). |
| Revoke on repeat account | ✅ | Covered; add a report of revoked credits for the admin console. |
| Spend only on first booking | 🔶 | Confirm the rule is enforced in `payment_quote`, not just the UI. |

### 3.6 Friends, invites and deep links

| Function | State | To do |
|---|---|---|
| `link_facebook`, `add_facebook_friends`, `my_friends` | 🔶 | Decided: launch with link invites only. Built: `features.facebookFriends` (off). Connecting Facebook to invite, from the invite gate or Settings → Facebook, asks for `user_friends` only when the flag is on. Turn it on once Meta approves `user_friends` in App Review. |
| Invite links `j/[code]`, `r/[username]` | 🔶 | Universal links and App Links: host `apple-app-site-association` and `assetlinks.json` on `lineup.app`; handle "app not installed" with a store redirect that keeps the code (deferred deep link). |
| Invite code safety | 🔶 | Rate-limit `join_booking`; codes expire when the game starts. |

### 3.7 Team lineup (Manage your team)

| Function | State | To do |
|---|---|---|
| `set_spot`, `set_kit`, `shuffle_lineup`, triggers | ✅ 13 tests | Real two-phone realtime test: organiser edits, player sees it in under 2 s. Confirm the realtime publication includes `booking_players` and `bookings` with RLS that lets players read their game. |
| Draft → booking carry-over (`applyDraft`) | 🔶 | Make it one server call (`hold_slot` accepting the lineup) so a crash between hold and apply can't lose the draft. |

### 3.8 Google Calendar

| Function | State | To do |
|---|---|---|
| `createTurfCalendar`, `putEvent`, `deleteEvent`, `listEvents` | 🔶 | Create the Google Cloud service account; verify that sharing the calendar to an owner's Gmail works. |
| `syncTurf`, `/api/calendar/sync` | 🔶 | A real scheduler (EAS cron, GitHub Actions or Supabase cron calling the route). Replace polling with Google push channels later. |
| Owner blocks → `turf_blocks` → availability | ✅ | Conflict rule: a block over a confirmed booking is rejected, and the owner is told. |
| Failure handling | ⬜ | Quota errors, revoked access, deleted calendar: mark the turf "calendar disconnected", show it to the owner, keep LineUp's own slots as the truth. |

### 3.9 Owner tools

| Function | State | To do |
|---|---|---|
| `register_turf`, `claim_turf`, `submit_kyc`, `review_kyc` | 🔶 | The review side needs the admin console (3.14). Test the document-photos bucket policy. |
| Schedule, price, plans, members, `record_cash_payment` | ✅ | Memberships paid online use `apply_payment` (built); check the monthly vs pack rules with a test. |
| Statements | 🔶 | Read from real payments; include refunds and payouts once 3.3 exists. |
| Turf shop and vending (`start_vend`, `mark_order`, IoT routes) | ✅ 26 IoT tests | Production machine keys and key rotation; run the firmware against the live server; Bangla QR acquirer notification (listed in LAUNCH.md). |

### 3.10 Matchday: live games, results, stats

| Function | State | To do |
|---|---|---|
| `pushGame`, `submit_result`, `confirm_result`, `pick_best`, `game_rescore` | ✅ | Offline referee: queue events on the phone and replay in order after a dead connection. |
| Overdue confirmation (`confirm_overdue_results`, 15 min cron) | 🔶 | Depends on `pg_cron` (gap 9). Needs the fallback job runner. |
| Disputes (`resolve_dispute`) | ⬜ | Admin console action, with both captains notified. |
| Stats views (`player_stats`, `team_records`) | ✅ | Index check on a seeded 50k-event database. |

### 3.11 Social: chat, connections, teams, safety

| Function | State | To do |
|---|---|---|
| Chat, DMs (`open_dm`, messages, `chat_members`) | 🔶 | Send path confirmed. Still to add: a rate limit, and blocking a user stops their messages being sent, not just shown. |
| Connections, team requests, `accept_team_request` | 🔶 | `accept_team_request` has no caller; add the captain's screen action. |
| Block (`block_user`) and report | 🔶 | Reports reach a queue the admin console reads; blocked users disappear from every list and from Kickoff matching. |
| Apple's UGC rule | 🔶 | Reporting, blocking, a way to contact support and removal within 24 hours must exist before iOS review. |

### 3.12 Notifications (new)

| Piece | To build |
|---|---|
| Tokens | `push_tokens(profile_id, token, platform, updated_at)`, registered on sign-in via `expo-notifications`; removed on sign-out and on delivery error. |
| Outbox | `notifications(id, profile_id, kind, payload, created_at, sent_at)` filled by triggers: friend joined, share due in 30 min, hold ending, game confirmed, lineup changed, Kickoff matched, payment failed, refund sent, result to confirm. |
| Sender | Server route or Edge Function reading the outbox every minute, sending through Expo push, deleting dead tokens. |
| Preferences | Per-kind switches; no marketing pushes without consent. |

### 3.13 Cups and referees (behind flags, v2)

Keep off. When enabled: `register_team`, entry payments, `assign_referee` and fixtures already exist. Needed first:
tournament admin screens, bracket generation, referee payout via 3.3. Do not start before launch.

### 3.14 Admin back office (new)

A small web app (Expo web route group `/admin`, guarded by an `admin` role in `profiles`) over security-definer
functions. Screens: turf claims and KYC review, disputes, reports, refunds due, reconciliation mismatches,
payout batches, credits ledger, banned identities (read only), user lookup by username, job health.

### 3.15 Retire the legacy booking model

Decided: delete. Remove the `host`, `find` and `lobby` screens, the lobby store actions and mirror calls, and
drop `lobbies`, `lobby_players` and their functions in a migration (there are no real users yet). "Find a game"
goes to Kickoff.

### 3.16 Entry QR at the gate (new)

| Piece | To build |
|---|---|
| Pass per player | `entry_passes(booking_id, profile_id, token, scanned_at, scanned_by)`. A pass is made for each player once the booking is confirmed (each squad member, each Kickoff team member, each solo). The token is random and signed by the server, so a screenshot of someone else's pass shows the wrong name. |
| Player screen | The game room shows the player's own QR, with their username and the kick-off time; it works offline once loaded. |
| Turf screen | The owner's scan screen (`expo-camera` is already installed) calls `scan_entry(token)`, which checks the turf, the night and the hour and records the scan. It shows "7 of 10 in" per side, so staff can cross-check a team at a glance. |
| Rules | A pass can be scanned once; a second scan shows when and by whom it was first scanned. Scans feed no-show handling (3.2). |

## 4. Cross-cutting work

**Scheduled jobs.** One table `job_runs(name, started_at, finished_at, ok, error)`, and every job writes to it.
Jobs: `expire_holds` (1 min), `match_solos` (2 min), `confirm_overdue_results` (15 min), calendar sync (5 min),
refund runner (5 min), notification sender (1 min), reconciliation (daily), credit sanity (daily), stale
credit-reservation release (hourly). Run them from Supabase cron where available **and** from a protected
`/api/jobs/[name]` route called by an external scheduler, so one failing does not stop the others.

**Security.** Row level security review for every table added in v2 (an automated test: for each table, a
non-owner can read nothing they shouldn't). Every security-definer function keeps `set search_path = ''` and an
explicit grant list (already the pattern; add a test that lists any function with public execute that isn't on an
allow list). Rate limits on OTP, invite join, username check and routes (a Postgres counter table, or the host's
limiter). Secrets only in EAS environment variables. Webhook and cron routes authenticated by secret.

**Observability.** Structured logs from each route with a request id; error reporting (Sentry for the app and
routes); a health route `/api/health` checking the database, EPS reachability and job freshness; alerts on: failed
refund, IPN verify failure, a job not run in 10 minutes, pending payments older than 1 hour.

**Data safety.** Daily backups, point-in-time recovery, a restore rehearsal before launch, and a migration
dry-run in a staging project first. Two projects: `lineup-staging` and `lineup-prod`.

**Testing and CI.**
1. Keep PGlite as the fast gate (`npm run check`).
2. Add route tests (Request in, Response out, with a fake Supabase and a fake EPS).
3. Add a "live smoke" script: sign in with a test number, book, pay in sandbox, refund, delete.
4. Add a GitHub Actions workflow: typecheck, lint, all tests on every push; migrations applied to a scratch database.
5. Add concurrency tests for the three race points: two holds on one slot, two payments for one share, two solos
   matched into one seat.

## 5. Order of work

Each phase ends with something runnable. Do not start a phase before the previous exit test passes.

**Phase 0: make it real (1 week).** Create a staging Supabase; push all migrations; fix every migration error that
PGlite didn't catch; configure Facebook, Apple, SMS; EPS sandbox; Google service account. Fix gaps 2, 3 and 12.
Exit: one real phone completes sign-up, booking and payment, and a second phone sees the lineup.

**Phase 1: money correct (1–2 weeks).** Idempotency keys, the new cancellation policy and reschedule passes,
refund runner, management-fee ledger, reconciliation job, `job_runs`, the external job route, payout tables and
`build_payout`. Exit: sandbox pay → cancel 3 days out → refund minus ৳50 → reconcile shows zero mismatch, and
the owner's payout line equals the booking total.

*Status 2026-11-17: built and tested in PGlite (`20261117000012_money.sql`, 43 new tests).*
- Cancellation policy (`cancel_terms`, `cancel_booking`), reschedule passes, turf credit and the day-early night.
- Fee ledger (`fees`), refund queue (`refunds`, `claim_refunds`, `refund_result`, `mark_refund_sent`).
- Double-payment refund in `share_paid`.
- Payouts (`build_payout`, `approve_payout`, `mark_payout_sent`, `discard_payout`), admins, `job_runs`, `run_jobs`, `money_health`.
- Server routes `/api/jobs/tick`, `/api/jobs/refunds` and `/api/jobs/reconcile`.

Not done:
- EPS has no published refund API, so refunds wait as "manual" for staff.
- The migration isn't applied to the live Supabase project.
- No admin screens yet (Phase 3).
- The app's cancel sheet hasn't been checked in a browser.

**Phase 1b: entry QR (3–4 days).** Passes, the player's QR, the owner's scan screen, no-show marking.
Exit: an owner scans a full team in under a minute and sees who is missing.

**Phase 2: keep people informed (1 week).** Push tokens, outbox, sender, preferences, ten notification kinds.
Exit: a friend joins and the host's locked phone buzzes.

**Phase 3: run the business (1–2 weeks).** Admin back office, KYC review, disputes, reports, owner payout approval,
statements on real data. Exit: a new turf goes from sign-up to verified to first payout with no database edits.

**Phase 4: harden (1 week).** Rate limits, RLS test, concurrency tests, route tests, CI, Sentry, alerts, backup
restore rehearsal, device attestation. Exit: the section 1 checklist is true for every feature.

**Phase 5: retire legacy and polish (3–5 days).** Delete lobbies (decided), deferred deep links, Google push
channels, and the Facebook friend picker once Meta approves.

## 6. Decisions

### Decided 2026-11-17

1. **Money model.** Owners keep 100% of every completed booking. LineUp takes a management and accounting fee
   instead of a commission, so every taka passes through one clean bank trail. Until v3 that fee is charged
   **only on cancellations** (the ৳50 per member below): a normal booking costs players exactly the turf's price.
   A monthly owner subscription comes in **v3**, not before.
2. **Single-player money is never refunded.** A Kickoff solo's fee, or one player's share, is not refunded on a
   cancellation or a no-show.
3. **Team cancellation, 48 hours or more before kick-off.** Every member is refunded their share minus ৳50. The
   ৳50 per member is LineUp's management fee. The team also gets **rescheduling priority**: one month to rebook
   at the same turf, ahead of other bookers.
4. **Team cancellation, less than 48 hours before.** No money back. The team still gets the month of
   rescheduling priority, and what each member paid carries over as reschedule credit, usable only at that turf
   within that month.
   - **What priority means** (both cancellation cases). For 30 days after cancelling, the team gets a 24-hour head
     start at that turf: each newly opened night is bookable by teams with a live pass a full day before anyone else.
   - **Unused reschedule credit** expires with the pass after 30 days, and the money stays with the turf.
5. **Legacy lobbies.** Delete them.
6. **Owner proof.** The owner confirms a phone number by SMS. If it matches the turf's listed number they are
   approved at once; otherwise LineUp reviews their ID photos. (Built: see gap 2.)
7. **Facebook friends.** Launch with link invites (Messenger, WhatsApp, Instagram). The in-app friend picker
   switches on once Meta approves `user_friends`.
8. **Entry QR (new feature).** Every team member and every solo player gets a unique booking QR on their phone.
   The turf scans each one at the gate and sees how many players to expect, so checking a team in is quick
   (3.16).

### Still open

1. **SMS provider** for Bangladeshi numbers, and the monthly cap you will accept.

## 7. Things only you can set up (code can't do them)

Supabase staging and production projects; a Meta developer app and App Review; Apple Sign in with Apple keys;
an SMS provider contract; an EPS merchant account with sandbox credentials, and confirmation of a refund API;
a Google Cloud project with the Calendar API and a service account; the domain `lineup.app` with the two
link-association files; a Sentry project; Apple Developer and Play Console accounts.
