# Module registry

The source of truth for which files belong to which domain, across every layer. Keep it current — an agent or teammate picking up a module should find every piece from this one page. Boundaries are a hard rule: cross-module access goes through the owning module's SDK slice, never a direct table read ([docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md#modules)).

A **module** is a vertical slice:
- **DB** — its migrations (tables, RLS, functions), tagged `-- module: <name>`.
- **Edge** — its Edge Functions, named `<module>-<action>`.
- **SDK** — its slice in `packages/sdk/src/<module>.ts`.
- **Types** — its types/zod in `packages/shared/src/<module>.ts`.
- **UI** — module-specific screens/components in `apps/mobile` (and later `apps/web`).

## Modules

### `auth`
Sign-in (phone/email/Google/Apple), sessions, identity linking, onboarding → role. Full design: [docs/AUTH.md](../docs/AUTH.md).
- DB: auth triggers, `profiles` insert/role, consent, `sync_my_identity()` (migration 008).
- Server: `backend/src/modules/auth` at `/api/auth` — `otp`, `otp/verify`, `email/signup`, `email/signin`, `idtoken` (Google/Apple), `refresh`, `signout`, `me`, `onboarding`, `identity/sync`, `email/link`. Endpoint table: [docs/AUTH.md](../docs/AUTH.md#client-specifics).
- App: `apps/mobile/src/backend/sync.ts` (`sendCode`, `verifyCode`, sign-out) via `src/backend/api.ts`.

### `identity`
Profiles, roles, availability/kit, KYC, player cards & card photos.
- DB: `profiles`, `kyc`, card photo storage + RLS.
- SDK: `identity.ts`. Types: `identity.ts`. Storage buckets: `kyc` (private), card photos.

### `turfs`
Turfs, slots, owners, memberships/plans, owner statements.
- DB: turfs, slots, plans, members, `register_turf`/`claim_turf`/`submit_kyc` RPCs.
- SDK: `turfs.ts`. Types: `turfs.ts`.

### `matchmaking`
Lobbies, "meet"/connections, invites, chat/messages, the live map signals.
- DB: lobbies, lobby players, connections, messages.
- Realtime: `lobby:<id>`, `turf:<id>`, `area:<id>`, `chat:<id>`.
- SDK: `matchmaking.ts`. Types: `matchmaking.ts`.

### `games`
Games, matches, referee flow, events, stats, tournaments/cups, confirmations.
- DB: games, events, stats, tournaments, standings, fixtures, confirmations.
- Realtime: `game:<id>`, `match:<id>`.
- SDK: `games.ts`. Types: `games.ts`.

### `wallet`
Balance, points (৳1 each), ledger, top-ups.
- DB: `wallet_ledger`, points, atomic credit/debit functions (idempotent).
- SDK: `wallet.ts`. Types: `wallet.ts`.

### `payments`
EPS gateway, Bangla QR, settlement of confirmed payments.
- DB: payments table, settle RPC (service-role only).
- Edge: `payments-initiate`, `payments-verify`, `payments-ipn`, `payments-return`.
- SDK: `payments.ts`. Types + zod (QR/webhook): `payments.ts`.

### `vending`
Drinks machines, the vend protocol, orders.
- DB: machines, orders, dev keys (seed).
- Server: `backend/src/modules/iot` — `POST /api/iot/poll` (machine, HMAC-signed), `vend`, `command`, `relay`, `GET orders/:id`, `POST orders/:id/cancel`, `dev-settle` (dev only). Signing in `iot.commands.ts` (pure), DB in `iot.service.ts`.
- Protocol: the no-import spec `apps/mobile/src/iot/protocol.ts`, mirrored by firmware `protocol.cpp` and copied byte-for-byte to `backend/src/lib/iot/protocol.ts`; vectors in `test:iot` (`backend/tests/iot.test.mjs`, also checks the copy hasn't drifted) + firmware `selfTest()` + dev keys in `seed.sql` — all change together.
- SDK: `vending.ts`. Types: `vending.ts`.

## Cross-cutting (not a module)
- **Realtime transport** — `RealtimeClient` + `RealtimeEvent` union; mock (demo) vs Supabase. Events belong to the module that emits them.
- **Jobs/cron** — `jobs-tick`, `jobs-refunds`, `jobs-reconcile` (referenced in `.env.example`, not built yet). Each job calls into a module; it doesn't own data.
