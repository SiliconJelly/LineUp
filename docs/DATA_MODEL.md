# Database structure plan, by who is using LineUp

> **Rebuilt 2026-11-22.** The schema now lives in nine use-case files, `supabase/migrations/20261122000000_foundation.sql`
> through `20261122000008_operations.sql` (46 tables), applied to LineUp-01 (`tawntsqnrfdphflprwpn`), the only Supabase
> project. Memberships/plans, cups (tournaments, fixtures) and referees were removed; `connections` became friend
> requests in `friends`. `docs/data-map.html` draws every use case, its flows and tables. The plan below is the
> history that led there; sections 3, 9 and 10 describe the old 15-file schema.

Written 2026-11-17 from the migrations in `supabase/migrations/` (the live project was not inspected: the
Supabase tools were not loaded in this session). This is a plan. No schema change has been made.

## 1. Principles

1. **One account, several hats.** A person is a `profile`. What they can do comes from rows that link them to
   things (turf staff, referee record, team captain, booking host), not from one fixed `role`. Today `profiles.role`
   is a single enum, so a turf owner who also plays, or a referee who also plays, is awkward. Keep `role` only as
   the app's default home screen.
2. **Money is a ledger, not a flag.** Every taka that moves is a row in one append-only table; balances and
   statements are sums of it. Today money is spread over `payments`, `credits` and a `refund_due` boolean.
3. **One source per fact.** Names, prices and kits are copied onto bookings only as a snapshot (what was charged
   or worn then), never read back as current.
4. **Private by column.** Players see usernames and cards. Phone, email, Facebook id, ban status and ID photos are
   never selectable by other users. The current column-level grants are right; keep the pattern and test it.
5. **Everything has an owner for security.** Each table has one clear "who may read / write" rule that a test
   proves.
6. **No orphans.** Polymorphic text references (`payments.ref_id`) become real foreign keys.
7. **History is kept.** Cancelled, refunded and deleted things stay as rows with a status and a time, so stats,
   disputes and accounting still add up. Deleting an account anonymises; it doesn't erase other people's games.

## 2. The people, and what each needs from the data

| Context | What they do | What the data must give them |
|---|---|---|
| **Player** | Books shares, plays Kickoff, tracks stats, chats | Fast "my next game", their shares and credit, stats, friends, a card |
| **Host / captain** | Holds a slot, invites, arranges the lineup, owns a team | Who paid, who hasn't, lineup control, team roster and history |
| **Solo player (Kickoff)** | Wants a game within a window and radius | A live request, a match, a clear "you're in" with the game's details |
| **Turf owner / staff** | Fills the pitch, gets paid, runs the shop | Schedule, availability rules, money in, payouts, customers, calendar, drinks |
| **Referee** | Runs the live match | Assignments, the live game, earnings |
| **Drinks machine** | Sells a drink | A signed order, a vend result, stock |
| **LineUp operations** | Verifies turfs, resolves disputes, refunds | Queues, an audit trail, reconciliation |

## 3. What exists today, and where it falls short

Good and keep: `profiles` (public card, private columns), `turfs`, `turf_staff`, `bookings` + `booking_players`,
`payments`, `credits`, `friends`, `identity_claims`, `solo_requests`, `turf_blocks`, `turf_calendars`,
`booking_invites`, `games` + `game_events` + `game_confirmations`, `chats`/`messages`, `teams`/`team_members`,
`vending_machines`/`machine_keys`, `shop_orders`, `owner_kyc`, and the views `player_stats`, `team_records`.

Falls short:

| # | Problem | Consequence |
|---|---|---|
| 1 | `profiles.role` is one value | A person can't hold two hats cleanly |
| 2 | `bookings` mixes three products (desk, squad, Kickoff) with many nullable columns | Hard to reason about, easy to get a half-filled row |
| 3 | `payments.ref_id` is untyped text; `provider` still lists `wallet` | Orphan payments, dead enum values |
| 4 | No ledger; `refund_due` is a boolean | Can't answer "what do we owe owners / players?" |
| 5 | No payouts, fees or settlements | Owners are never paid |
| 6 | Turf hours are `slot_hours smallint[]` | Can't express different prices by hour or day, closed days, holidays, 90-minute rules |
| 7 | No notification or push token tables | Nothing to send pushes from |
| 8 | No audit log, no admin role | Support and disputes can't be traced |
| 9 | Ids mix `text` and `uuid` | Joins need casts; easy to mismatch |
| 10 | No reliability or no-show record per player | Can't protect hosts from no-shows |
| 11 | `games.side_a/side_b uuid[]` | Can't enforce that a player belongs to one side or index by player |
| 12 | Cups, referees, memberships and the legacy `lobbies` carry weight the launch product doesn't use | More surface to secure and test |

## 4. Plan by context

### 4.1 Player

Keep `profiles` as the card. Split what changes rarely from what changes often.

| Table | Change | Why |
|---|---|---|
| `profiles` | Add `last_seen_at`, `locale`. Move `banned_until` and `verified_at` into `account_standing` | Keeps private state off the card table; one place to audit |
| `account_standing` (new) | `profile_id pk, verified_at, banned_until, ban_reason, strikes` | Reason and strikes support appeals; stays unreadable to players |
| `player_reliability` (new, maintained by triggers) | `profile_id pk, games_booked, games_played, no_shows, late_cancels, score` | Hosts see a score; powers no-show rules |
| `friends` | Keep. Add `status` (`pending`, `accepted`, `blocked`) only if friend requests become a thing | Referral and Facebook friends are auto-accepted today |
| `credits` | Keep as the player-facing view of the ledger (section 4.5) | Shown on the invite screen |
| `push_tokens` (new) | `profile_id, token, platform, updated_at` | Phase 2 |
| `notification_prefs` (new) | `profile_id, kind, enabled` | Consent per kind |

"My next game" is a **view**: `my_games` = bookings the player is in, with turf, time, share, paid state, sorted
by start. One query serves the home widget, the Kickoff tab and the schedule.

### 4.2 Host and captain (squad bookings)

Split `bookings` so each row means one thing:

- `bookings` keeps the shared core: `id, turf_id, starts_at timestamptz, ends_at timestamptz, minutes, status,
  price_total, host_id, created_at`. Store `starts_at`/`ends_at` (one real timestamp) instead of `night` + `hour`.
  This makes overlap checks one exclusion constraint (`exclude using gist (turf_id with =, tstzrange(starts_at, ends_at) with &&) where status in ('forming','confirmed')`),
  which replaces the hand-written overlap logic and removes double-booking at the database level.
- `booking_kind` stays an enum (`desk`, `squad`, `kickoff`). Kind-specific data moves to child tables:
  `squad_details(booking_id pk, per_side, kit_a, kit_b, hold_until)`, `kickoff_details(booking_id pk, team_a, team_b, radius_km, window)`,
  `desk_details(booking_id pk, label, paid_method)`.
- `booking_players` keeps `(booking_id, profile_id)` and gains explicit `status` (`invited`, `joined`, `paid`, `left`, `removed`) instead of inferring from `paid_at` and absence.
  Lineup fields (`side, position, shirt`) move to `lineup_spots(booking_id, profile_id, side, position, shirt)` with
  `unique (booking_id, side, shirt)`, the rule the triggers enforce today.
- `teams` + `team_members`: add `status` on members (`invited`, `active`, `left`) and a `team_stats` view.

### 4.3 Solo player (Kickoff)

- `solo_requests`: keep. Add `status` (`open`, `matched`, `expired`, `cancelled`), `matched_booking_id`, `expires_at`.
  Add a partial unique index so one player has one open request per window.
- `kickoff_matches` (new, optional): records each match decision (`request_id, booking_id, side, distance_m, matched_at`).
  This is how we debug "why did I get this game" and tune matching.
- `booking_players.via` already says `solo`; keep it, because it drives the ৳20 credit.

### 4.4 Turf owner and staff

| Table | Change | Why |
|---|---|---|
| `turfs` | Drop `slot_hours`, `price_per_hour`. Add `status` (`pending`, `live`, `paused`), `timezone`, `cancel_hours`, `fee_bps` | Pricing and hours become data; per-turf cancellation and fee |
| `turf_pitches` (new) | `id, turf_id, name, format, rooftop, active` | A venue can have several pitches. Bookings point at a pitch, so two 5-a-side pitches at one venue stop clashing |
| `turf_hours` (new) | `pitch_id, weekday, opens, closes` | Opening hours per weekday |
| `turf_prices` (new) | `pitch_id, weekday, from_hour, to_hour, price, valid_from, valid_to` | Peak/off-peak, weekend, holiday pricing. Booking copies the price at the time |
| `turf_blocks` | Keep. Add `pitch_id`, `source` (`owner`, `google`) | Google events and owner blocks are the same thing |
| `turf_staff` | Add `role` values `owner`, `manager`, `desk` and per-role permissions | Desk staff shouldn't see payouts |
| `turf_claims`, `owner_kyc` | Keep. Add `reviewed_by` | Audit |
| `customers` (view) | Distinct players who booked this turf, with first/last visit and spend | The owner's repeat-customer list, with no extra table to maintain |
| Memberships and `plans` | Freeze (feature flag). Keep tables, stop building on them | Not part of the launch product |

### 4.5 Money (cross-cutting, the most important change)

One append-only ledger, double entry in spirit (every movement has a debit account and a credit account):

- `ledger_accounts`: `id, kind (player_credit | lineup_revenue | turf_payable | gateway_clearing | refunds_payable), owner_id`.
- `ledger_entries`: `id, created_at, account_id, amount (signed), payment_id, booking_id, kind, memo`. Never updated or deleted.
- Rule: every payment settle, credit grant, credit spend, refund and payout writes entries in one transaction. A nightly
  check asserts that all entries sum to zero and that `turf_payable` matches what we owe.
- `payments`: keep as the gateway record. Replace `ref_id` text with nullable real keys:
  `booking_id`, `membership_id`, `order_id`, plus a `check (num_nonnulls(...) = 1)`. Remove `wallet` from `provider`.
  Add `idempotency_key unique`, `refunded_at`, `refund_ref`.
- `credits` becomes a **view** over `ledger_entries` for the player's credit account, so the app screen doesn't change.
- `payout_batches(id, turf_id, period, gross, refunds, fee, net, status, bank_ref)` and `payout_lines(batch_id, payment_id)`.
- `fee_bps` on the turf at the time of the booking is copied to the booking, so changing the fee later never rewrites history.

### 4.6 Referee

Frozen behind the `referees` flag for launch. Keep `referees` and `referee_turfs`. When enabled, add
`referee_assignments(game|booking, referee_id, fee, status)` so earnings come from rows, not from `referees.fee`.

### 4.7 Live match and stats

- Replace `games.side_a/side_b uuid[]` with `game_players(game_id, profile_id, side, jersey)`. This lets stats join by
  player, enforces one side per player, and supports "my games" without scanning arrays.
- Keep `game_events` as the immutable timeline. `player_stats` and `team_records` stay views; add a materialised
  `player_stats_mv` refreshed after each confirmed result only if the view becomes slow (check at 50k events).
- `game_confirmations` stays. Add `disputes(game_id, raised_by, reason, status, resolved_by, resolved_at)`.

### 4.8 Drinks machine

Mostly right. Add `vend_events(order_id, machine_id, kind, at, detail)` (an append-only log: shown, paid, dropped,
jammed) so refunds and support can see what happened. Link `shop_orders.payment_id` to `payments` for the ledger.

### 4.9 Operations and trust

- `admin_roles(profile_id, role)` instead of putting `admin` in `profiles.role`. Also revokes the current grant that
  lets players update their own `role`.
- `audit_log(id, at, actor_id, action, subject_table, subject_id, before jsonb, after jsonb)`, written by every
  admin function and by cancel/refund/payout functions.
- `reports(...)` keep, add `status`, `handled_by`, `handled_at`.
- `job_runs(name, started_at, finished_at, ok, error)` for scheduled jobs.
- `notifications` outbox (see the backend plan, 3.12).

## 5. Rules the database should enforce itself

| Rule | How |
|---|---|
| No two live bookings overlap on a pitch | GiST exclusion constraint on `tstzrange(starts_at, ends_at)` |
| One shirt number per side | Unique `(booking_id, side, shirt)` |
| One open solo request per player and window | Partial unique index |
| A payment pays exactly one thing | `check (num_nonnulls(booking_id, membership_id, order_id) = 1)` |
| A paid share is counted once | Unique `(payment_id)` on the share row; idempotency key on `payments` |
| Credits and money never go negative | Check on the ledger balance per account, via a deferred constraint trigger |
| A confirmed game's total of shares equals the price | Constraint trigger on confirmation |
| Only the host or turf cancels | Already in `cancel_booking`; add a test per role |
| Banned accounts can't act | `assert_good_standing` stays; add it to every write function and test the list |

## 6. Row-level security map

| Table group | Player | Host/captain | Owner/staff | Admin |
|---|---|---|---|---|
| Profiles (card columns) | read all | read all | read all | read all |
| Private profile columns, standing, claims | none | none | none | read |
| Bookings / booking_players | own games | own games | their turf | read |
| Lineup | read own game; write own spot | write all in own game | read | read |
| Payments, ledger | own | own | their turf, net of fee | read |
| Payouts, KYC | none | none | own turf | read/write |
| Turf pricing, hours, blocks | read | read | write own turf | read/write |
| Reports, audit log, jobs | none | none | none | read/write |

Each cell becomes a test: sign in as that role, try the read and the write, and assert the result.

## 7. Migration approach

The live project is empty, so there is no data to preserve. That makes this the cheapest time to restructure.

1. **Step A (now):** push the existing 11 migrations to the empty project and run the seed. Confirm they apply on real
   Supabase. This is the baseline.
2. **Step B:** write one new migration series, `0012` to `0016`, in this order, each with tests, and each leaving the
   app working:
   1. `0012` money: `ledger_*`, typed `payments` keys, `credits` view, payout tables.
   2. `0013` bookings: `starts_at/ends_at`, the exclusion constraint, kind child tables, `lineup_spots`.
   3. `0014` turfs: pitches, hours, prices, drop `slot_hours`/`price_per_hour`.
   4. `0015` people: `account_standing`, `player_reliability`, `admin_roles`, revoke player `role` update.
   5. `0016` operations: `audit_log`, `job_runs`, notifications, `game_players`, disputes.
3. Update `src/backend/map.ts`, `load.ts` and `src/booking/actions.ts` in the same step as each migration, then the
   seed (`scripts/gen-seed-sql.mjs`).
4. Because there are no users yet, squash steps A and B into a clean baseline before launch so production starts from
   one tidy schema, not 16 files.

## 8. What I'd do first

The two changes that remove the most risk: the **ledger** (4.5) and the **overlap constraint** (4.2). Everything else
is cleanup around them. Do both before any real money moves.

## 9. Decisions only you can make

1. **Several pitches per turf.** Do owners have more than one pitch at one address? (Strongly suggested: yes.)
2. **Fee model.** Percentage per share, flat, or subscription; it decides `fee_bps` and the payout maths.
3. **Reliability score.** Visible to hosts, or internal only?
4. **Memberships and cups.** Delete the tables now (no users) or keep them frozen?
5. **Squash before launch.** Collapse the migrations into one baseline after the restructure?

## 10. Status (2026-11-19)

Migration `20261119000014_integrity.sql` is written and tested (299 database checks pass). It is **not applied to
Supabase yet**. Done from this plan:

| Plan item | Where |
|---|---|
| No overlapping games on a pitch (4.2, section 5) | `bookings.starts_at/ends_at` + `bookings_no_overlap` exclusion constraint |
| One shirt number per side | unique index `booking_players_shirt`; `set_spot` swaps through a free moment |
| One side per player in a game (4.7) | `game_players`, kept in step with `games.side_a/side_b` |
| Payments tied to what they pay for (4.5) | `payments.booking_id / membership_id / order_id`; `wallet` provider removed |
| Audit trail (4.9) | `audit_log` on payouts, refunds, admins, KYC, turf staff and standing changes |
| Reliability (4.1) | `player_reliability` view (server only) and `my_reliability()` |
| Push tokens, preferences, outbox (4.1, 4.9) | `push_tokens`, `notification_prefs`, `notifications`; triggers for friend joined, game confirmed or cancelled, Kickoff matched, refund sent |
| Entry QR (decided 2026-11-17) | `entry_codes`, `my_entry()`, `scan_entry()` with a headcount per side |
| Drinks-order trail (4.8) | `vend_events` |

Money (refunds, fees, payouts, admins, job log) was built separately in `20261117000012_money.sql`.

Not done, on purpose:

- **Pitches, opening hours and price rules per turf (4.4).** This rewrites availability, holding and payment quotes,
  so it needs its own migration and app change.
- **Moving standing columns into `account_standing`, `booking_kind` child tables, `lineup_spots`.** Renames of
  columns many functions use; low value next to the constraints above. Revisit before the pre-launch squash.
- **Legacy lobbies removal** (decided 2026-11-17): app screens and `host_lobby` still exist.
- **Sending the notifications.** The outbox fills; a server job must send them through Expo push.
- **Applying to Supabase.** Waiting on your go-ahead. The CLI is logged in and the project is linked; it needs
  the migration history repaired first (two migrations were recorded under other version numbers).
