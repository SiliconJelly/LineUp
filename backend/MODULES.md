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
- Server: `backend/src/modules/identity` at `/api/identity` — `PATCH profile`, `POST uploads` (a one-time upload URL in the caller's own folder), `POST kyc`, `GET referee-invite`, `POST blocks`, `POST reports`, `DELETE account`.

### `turfs`
Turfs, slots, owners, memberships/plans, owner statements.
- DB: turfs, slots, bookings, plans, memberships, referees/`referee_turfs`; `register_turf`, `claim_turf`, `book_slot`, `mark_booking_paid`, `assign_referee`, `mark_arrived`, `check_in`, `add_referee`, `remove_referee`, `join_turf`, `record_cash_payment`, `turf_nights` RPCs.
- Server: `backend/src/modules/turfs` at `/api/turfs` — register/claim/price, plans (price, join), `GET slots`, bookings (book, paid, referee, arrivals, checkin), referees, members (add, payments).

### `matchmaking`
Lobbies, "meet"/connections, invites, chat/messages, the live map signals.
- DB: lobbies, lobby players, connections, messages.
- Server: `backend/src/modules/matchmaking` at `/api/matchmaking` — lobbies (host, join, leave, cancel, invites), connections (ask, accept), `team-requests`, chats (`dm`, messages, read).
- Realtime: `messages`, `lobbies`, `lobby_players`, `connections` changes on the app's one channel (`realtime/supabase.ts`).

### `games`
Games, matches, referee flow, events, stats, tournaments/cups, confirmations.
- DB: games, events, stats, tournaments, standings, fixtures, confirmations.
- Server: `backend/src/modules/games` at `/api/games` — `GET /:game`, `POST /:game/sync` (the referee console's upload: create once, update, add/remove events, idempotent), `submit`, `best`, `confirm`, `fixtures/:fixture/referee`, `tournaments/:tournament/teams`.
- Realtime: `games`, `game_confirmations`, `fixtures` changes.

### `wallet`
Balance, points (৳1 each), ledger, top-ups.
- DB: `wallet_ledger`, points, atomic credit/debit functions (idempotent): `pay_with_wallet`, `start_payment`.
- Server: `backend/src/modules/wallet` at `/api/wallet` — `POST pay` (points), `POST topups/qr` (Bangla QR top-up), `GET payments/:payment` (status).

### `payments`
SSLCommerz gateway, Bangla QR, settlement of confirmed payments.
- DB: payments table (`provider` is `sslcommerz` / `wallet` / `cash`, migration 009), settle RPC (service-role only).
- Server: `backend/src/modules/payments` at `/api/payments` — `POST initiate`, `GET verify`, `POST ipn` (SSLCommerz, form-encoded), `GET|POST return`. Gateway client: `backend/src/lib/sslcommerz.ts`. Nothing settles on the IPN's or the browser's word: the server asks SSLCommerz by `tran_id` first (ARCHITECTURE ADR #9).

### `vending`
Drinks machines, the vend protocol, orders.
- DB: machines, orders, dev keys (seed).
- Server: `backend/src/modules/iot` — `POST /api/iot/poll` (machine, HMAC-signed), `vend`, `command`, `relay`, `GET orders/:id`, `POST orders/:id/cancel`, `dev-settle` (dev only). Signing in `iot.commands.ts` (pure), DB in `iot.service.ts`.
- Protocol: the no-import spec `apps/mobile/src/iot/protocol.ts`, mirrored by firmware `protocol.cpp` and copied byte-for-byte to `backend/src/lib/iot/protocol.ts`; vectors in `test:iot` (`backend/tests/iot.test.mjs`, also checks the copy hasn't drifted) + firmware `selfTest()` + dev keys in `seed.sql` — all change together.
- The turf's shop: `backend/src/modules/shop` at `/api/shop` — `POST orders` (`buy_at_turf`), `orders/:order/status` (`mark_order`), `PATCH items/:item` (stock), `machines/:machine/claim` (`claim_machine`).

## Cross-cutting (not a module)
- **Read model** — `backend/src/modules/world` at `/api/world`: `GET /session` (role, turf, referee record) and `GET /?night=&turf=` (every row the caller can see, ~35 queries in three waves, as the caller). Sections are grouped by owning module in `world.service.ts`; the app maps the rows (`apps/mobile/src/backend/map.ts`).
- **Data-module plumbing** — `backend/src/lib/http.ts`: `handle(schema, fallback, fn)` (validate body + query + params, run as the caller), `rpc`/`rows`/`done`, and `dbError` (a SQL function's own message goes back word for word; Postgres's built-in denials get plain words).
- **Hosted smoke test** — `backend/scripts/smoke-hosted.mjs` (`npm run smoke:hosted -- --yes`): every live path through the API against a real project, with throwaway accounts it removes after.
- **Realtime transport** — `RealtimeClient` + `RealtimeEvent` union; mock (demo) vs Supabase. Events belong to the module that emits them.
- **Jobs/cron** — `jobs-tick`, `jobs-refunds`, `jobs-reconcile` (referenced in `.env.example`, not built yet). Each job calls into a module; it doesn't own data.
