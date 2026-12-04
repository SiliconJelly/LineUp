# Module registry

The source of truth for which files belong to which domain, across every layer. Keep it current — an agent or teammate picking up a module should find every piece from this one page. Boundaries are a hard rule: cross-module access goes through the owning module's service or routes, never a direct table read ([docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md#modules)).

A **module** is a vertical slice:
- **DB** — its migrations (tables, RLS, functions), tagged `-- module: <name>`.
- **Edge** — its Edge Functions, named `<module>-<action>`.
- **Server** — `backend/src/modules/<module>/{routes,controller,service,schema}.ts`, mounted at `/api/<module>` in `app.ts`.
- **App** — the live-mode call in `apps/mobile/src/backend/sync.ts` (or `realtime/supabase.ts`), and the module's screens.

## Modules

### `auth`
Sign-in (phone/email/Google/Apple), sessions, identity linking, onboarding → role. Full design: [docs/AUTH.md](../docs/AUTH.md).
- DB: auth triggers, `profiles` insert/role, consent, `sync_my_identity()` (migration 008).
- Server: `backend/src/modules/auth` at `/api/auth` — `otp`, `otp/verify`, `email/signup`, `email/signin`, `idtoken` (Google/Apple), `refresh`, `signout`, `me`, `onboarding`, `identity/sync`, `email/link`. Endpoint table: [docs/AUTH.md](../docs/AUTH.md#client-specifics).
- App: `apps/mobile/src/auth` (every method, sign-out, onboarding, add an email) via `src/backend/api.ts`.

### `identity`
Profiles, roles, availability/kit, KYC, player cards & card photos.
- DB: `profiles`, `owner_kyc`, `blocks`, `reports`, card photo storage + RLS. Storage buckets: `kyc` (private), `avatars` (card photos).
- Server: `backend/src/modules/identity` at `/api/identity` — `PATCH profile`, `POST uploads` (a one-time upload URL in the caller's own folder), `POST kyc`, `GET referee-invite`, `POST referrer`, `POST blocks`, `POST reports`, `DELETE account`.

### `turfs`
Turfs, slots, owners, memberships/plans, owner statements.
- DB: turfs, slots, bookings, plans, memberships, referees/`referee_turfs`; `register_turf`, `claim_turf`, `book_slot`, `mark_booking_paid`, `assign_referee`, `mark_arrived`, `check_in`, `add_referee`, `remove_referee`, `join_turf`, `record_cash_payment`, `turf_nights` RPCs.
- Server: `backend/src/modules/turfs` at `/api/turfs` — register/claim/price, plans (price, join), `GET slots`, bookings (book, paid, referee, arrivals, checkin), referees, members (add, payments), `POST :turf/holds/:booking/decline` (a shared slot, as an exception).
- Shared slots (migration 012): `payouts` (what LineUp owes each turf, the next working day after a slot is confirmed; `held` until the owner's KYC is verified), `decline_hold`, `due_payouts`, `mark_payout_sent` (staff, server only). A shared slot's money isn't the turf's payment: share payments have no `turf_id`, and `mark_booking_paid` refuses them.

### `matchmaking`
Lobbies, "meet"/connections, invites, chat/messages, the live map signals.
- DB: lobbies, lobby players, connections, messages.
- Server: `backend/src/modules/matchmaking` at `/api/matchmaking` — lobbies (host, join, leave, cancel, invites), connections (ask, accept), `team-requests`, chats (`dm`, messages, read).
- Shared slots ([docs/SOLO-PLAY.md](../docs/SOLO-PLAY.md), migration 012): a player holds a slot by paying a share (price ÷ minimum players), the booker approves every ask, the full price must be in within 48 hours, extra players' money comes back to everyone as points at kick-off, every other refund is cash back.
  - DB: `bookings.mode = 'shared'` + `hold_status`, `booking_shares`, `seat_requests`, `lobbies.shared`; `hold_slot`, `request_seat`, `withdraw_seat_request`, `answer_seat_request`, `invite_to_slot`, `set_max_players`, `pay_for_friend`, `leave_slot`, `give_up_seat`, `open_late_seat`; internal `take_share` (the `share` branch of `apply_payment`), `refund_share`, `release_hold`; jobs `release_shared_holds`, `expire_seats`, `settle_shared_slots`, `detect_no_shows` (no-shows forfeit their refund, reliability recounted), `award_turnout_points` (play/kick-off/streak/referral points, migration 019), `fire_auto_joins` (migration 020).
  - Auto-join and half-squad pairing (migration 020): `auto_joins`, `seat_requests.party`; `save_auto_join`, `cancel_auto_join`; internal `ask_seat` (the body of `request_seat`, for anyone), `fire_auto_join`, trigger `seat_party` (the booker's yes seats the asker's friends as pre-approved invites).
  - Server: `POST slots`, `slots/:booking/{max,leave,give-up,friend,cancel,late-seat}`, `lobbies/:lobby/{requests,seat-invites}`, `requests/:id/{answer,withdraw}`, `auto-joins`, `auto-joins/:id/cancel`. Shares are paid through the usual payment routes with purpose `share`.
  - Realtime: `booking_shares`, `seat_requests`, `refunds`, `payouts`.
- Realtime: `messages`, `lobbies`, `lobby_players`, `connections` changes on the app's one channel (`realtime/supabase.ts`).

### `games`
Games, matches, referee flow, events, stats, tournaments/cups, confirmations.
- DB: games, events, stats, tournaments, standings, fixtures, confirmations.
- Server: `backend/src/modules/games` at `/api/games` — `GET /:game`, `POST /:game/sync` (the referee console's upload: create once, update, add/remove events, idempotent), `submit`, `best`, `confirm`, `fixtures/:fixture/referee`, `tournaments/:tournament/teams`.
- Realtime: `games`, `game_confirmations`, `fixtures` changes.

### `wallet`
Balance, points (৳1 each), ledger, top-ups.
- DB: `wallet_ledger`, points, atomic credit/debit functions (idempotent): `pay_with_wallet`, `start_payment`. Points v2 (migration 019): `reward` points for playing, kick-off seats, streaks, referrals (`set_referrer`) and MVP (`finalize_game`), amounts in `points_for()`; earned points expire after 12 months (`expire_points`, payouts job; `points_expiring`).
- Server: `backend/src/modules/wallet` at `/api/wallet` — `POST pay` (points), `POST topups/qr` (Bangla QR top-up), `GET payments/:payment` (status).

### `payments`
Three gateways, settlement of confirmed payments (ARCHITECTURE ADR #9).
- DB: payments table (`provider`: `sslcommerz` / `bkash` / `banglaqr` / `wallet` / `cash`; `gateway_ref`, the gateway's id for the attempt), `gateway_tokens` (server only), `start_payment(..., gateway)`, `settle_payment(..., via)` (service-role only; refuses another gateway's confirmation). Migration 009.
- Purpose `share` (migration 012): a seat in a shared slot; `ref` is the share id. `payment_quote` refuses a seat that lapsed, filled or ran out of time; a payment that settles after the seat filled is refunded the way it came.
- Cash back (migration 012): `refunds` (one row per payment, ever; `via` sslcommerz / bkash / manual for Bangla QR), sent by `refunds.service.ts` (`sendRefunds`, in the `refunds` job) with `refund()` / `refundStatus()` in `lib/sslcommerz.ts` and `lib/bkash.ts`. SQL: `refund_payment`, `claim_refunds`, `refunds_to_check`, `refund_sent`, `refund_done`, `refund_failed`, `mark_refund_done` (staff). A refund whose outcome is unknown is checked with the gateway, never sent again blind. Points payments go straight back to the ledger.
- Server: `backend/src/modules/payments` at `/api/payments`:
  - `GET methods`: `{ sslcommerz, bkash, banglaqr }`, each `live` / `test` / `off`, so the app shows only what works.
  - SSLCommerz (`lib/sslcommerz.ts`): `POST initiate`, `POST ipn` (form-encoded), `GET|POST return`.
  - bKash (`lib/bkash.ts`): `POST bkash/initiate`, `GET bkash/callback` (executes the payment, once).
  - Bangla QR (`lib/banglaqr.ts`): `POST banglaqr/notify`, the acquirer's HMAC-signed notification (`x-lineup-timestamp`, `x-lineup-signature`, body `{ reference, amount, currency, status, acquirerRef, payerApp }`). QRs start at `POST /api/wallet/topups/qr` and `POST /api/iot/vend`; in production without `BANGLA_QR_WEBHOOK_SECRET` both refuse (nothing could settle them).
  - `GET verify`: asks the payment's own gateway and records the answer.
- Nothing settles on a callback's word: the server asks the gateway, or checks the acquirer's signature, first.

### `vending`
Drinks machines, the vend protocol, orders.
- DB: machines, orders, dev keys (seed).
- Server: `backend/src/modules/iot` — `POST /api/iot/poll` (machine, HMAC-signed), `vend`, `command`, `relay`, `GET orders/:id`, `POST orders/:id/cancel`, `dev-settle` (dev only). Signing in `iot.commands.ts` (pure), DB in `iot.service.ts`.
- Protocol: the no-import spec `apps/mobile/src/iot/protocol.ts`, mirrored by firmware `protocol.cpp` and copied byte-for-byte to `backend/src/lib/iot/protocol.ts`; vectors in `test:iot` (`backend/tests/iot.test.mjs`, also checks the copy hasn't drifted) + firmware `selfTest()` + dev keys in `seed.sql` — all change together.
- The turf's shop: `backend/src/modules/shop` at `/api/shop` — `POST orders` (`buy_at_turf`), `orders/:order/status` (`mark_order`), `PATCH items/:item` (stock), `machines/:machine/claim` (`claim_machine`).

### `jobs`
Scheduled work, for a scheduler holding `CRON_SECRET`, never the app. Each job calls into the module that owns the work and doesn't own data itself, except its own last runs.
- DB: `jobs` (last run, result, error; server only), `record_job`, `expire_all_vends` (tick), `refund_stuck_vends` + `vend_refund_after` (refunds), `machine_report` taking back a refund when a drop is reported after it, `shop_orders.auto_refunded_at`, `payments.checked_at`, partial indexes on open orders and pending payments. Migration 011.
- Server: `backend/src/modules/jobs` at `/api/jobs`: `GET /` (last runs, `late`), `POST|GET /:job` for `tick`, `refunds`, `reconcile`, `payouts`. `reconcile` is `reconcilePending()` in the payments service (it asks the gateways).
- Shared slots (migration 012): `tick` also releases unpaid holds (15 min) and holds past their deadline, expires unpaid seats and unanswered asks, settles kick-off rebates and makes held payouts due once the owner is verified; `refunds` also sends gateway refunds (`sendRefunds`); `payouts` lists what's due today for staff (`due_payouts`).
- Script: `npm run jobs -- --yes [job]` / `--status` (`scripts/run-jobs.mjs`). Scheduling: [AGENTS.md](AGENTS.md#scheduled-jobs).

## Cross-cutting (not a module)
- **Read model** — `backend/src/modules/world` at `/api/world`: `GET /session` (role, turf, referee record) and `GET /?night=&turf=` (every row the caller can see, ~35 queries in three waves, as the caller). Sections are grouped by owning module in `world.service.ts`; the app maps the rows (`apps/mobile/src/backend/map.ts`).
- **Data-module plumbing** — `backend/src/lib/http.ts`: `handle(schema, fallback, fn)` (validate body + query + params, run as the caller), `rpc`/`rows`/`done`, and `dbError` (a SQL function's own message goes back word for word; Postgres's built-in denials get plain words).
- **Hosted smoke test** — `backend/scripts/smoke-hosted.mjs` (`npm run smoke:hosted -- --yes`): every live path through the API against a real project, with throwaway accounts it removes after.
- **Realtime transport** — `RealtimeClient` + `RealtimeEvent` union; mock (demo) vs Supabase. Events belong to the module that emits them.
- **Jobs** — now a module (`jobs`, above).
