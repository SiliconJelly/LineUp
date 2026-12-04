# Checkpoint rewrite: client architecture changes

Status: all five phases built (2026-12-04). Each phase is one session; read this file at the start, then the phase you're on.

Source: the client's "LineUp System Architecture: One Page" document (two pages: "How LineUp works" and "Architecture and rules"). The gap analysis that produced this plan compared that document against the codebase as of `development` on 2026-12-03.

## What the client changed

The client's document redefines how a shared slot's checkpoint works, how money is split, and adds enforcement rules the current code doesn't have. The core product flow (hold → fill → checkpoint → confirmed or released → owner paid) stays, but the checkpoint timing, pricing, settlement and penalty rules all change.

### Summary of every gap

| # | Gap | Current code | Client wants | Phase |
|---|-----|-------------|-------------|-------|
| 1 | Time lanes | One 48h fill window for all slots | Three lanes: PLANNED (>48h, checkpoint 24h before), SHORT NOTICE (6–48h, checkpoint halfway, curfew 11pm–8am), KICK-OFF (<6h, 10 pay in 30 min or manager covers) | 1 |
| 2 | Confirmation threshold | `total_paid >= price` (all min_players) | 10 or more paid = confirmed; 9 or fewer = released | 1 |
| 3 | Upfront pricing | Share = `ceil(price / min_players)`, everyone pays that | Everyone pays `ceil(price / 10)` upfront; difference refunded at settlement based on actual count | 1 |
| 4 | Substitute seat split | Extra-player money → points to everyone equally; LineUp takes 0% | Substitute's seat: 75% as squad points, 25% to LineUp | 2 |
| 5 | Late joiner half-price | No concept | After 15 min of play, new joiners pay half | 2 |
| 6 | QR check-in gates points | Rebate settled at kick-off by `tick` regardless | Substitute points only after the substitute's QR check-in | 2 |
| 7 | No-show penalty | `reliability` is static seed data | No refund + reliability score drops | 3 |
| 8 | Owner late-cancel penalty | `decline_hold()` refunds, no penalty | Bonus points to players + owner drops in search | 3 |
| 9 | Points expansion | Earn: rebates. Spend: drinks, QR. No expiry | Earn: streaks, referrals, MVP. Spend: fee waivers, priority seats, kits, tournament entry. 12-month expiry | 4 |
| 10 | Matching | Not built (phases 4–6 of SOLO-PLAY.md) | Google Maps, auto-join, half-squad pairing | 5 |

---

## Phase 1 — Core checkpoint rewrite

**Goal:** Replace the single 48-hour deadline with three time lanes, change the confirmation threshold to 10 paid, and switch to fixed upfront pricing with variable refund.

**Branch:** `feat/checkpoint-v2`

### What to change

#### 1a. Time lanes

The slot's "lane" is determined by how far away kick-off is **when the slot is held**:

| Lane | Time to kick-off | Checkpoint fires |
|------|-----------------|-----------------|
| PLANNED | > 48 hours | 24 hours before kick-off |
| SHORT NOTICE | 6–48 hours | Halfway between hold time and kick-off, but never between 23:00 and 08:00 (Asia/Dhaka) — clamp to 08:00 next morning or 23:00 same night |
| KICK-OFF | < 6 hours | 30 minutes after the hold is created |

Empty (unclaimed) slots slide into KICK-OFF on their own as time passes. A *booked* game keeps its lane.

**Files to change:**
- `backend/supabase/migrations/` — new migration (013 or next):
  - Add `lane text check (lane in ('planned', 'short_notice', 'kickoff'))` to `bookings`
  - Replace `fill_window()` with `checkpoint_at(held_at, kick_off)` that returns the checkpoint time per lane
  - Rewrite `slot_deadline()` to use `checkpoint_at`
  - Rewrite `hold_slot()` to compute and store the lane and `pay_by` per the lane rules
  - Rewrite `release_shared_holds()` to release at the lane's checkpoint, not at `pay_by` alone
- `apps/mobile/src/data/domain.ts` — add `lane` to `SharedSlot`
- `apps/mobile/src/data/solo.ts` — lane display logic
- `apps/mobile/src/components/sharedSlot.tsx` — show lane badge and correct countdown
- `apps/mobile/src/backend/map.ts` — map the new column
- `apps/mobile/src/store/useLineUp.ts` — demo mode: compute lane from time-to-kickoff
- `apps/mobile/src/store/solo.ts` — same
- `backend/src/modules/world/world.service.ts` — `slot_listings` returns lane

#### 1b. Confirmation threshold = 10

Currently: `if total >= k.price then confirm`. Change to: `if paid_count >= 10 then confirm`.

The 10-player threshold is for a 6-a-side example (the doc's running example). The rule as stated is format-agnostic ("10 or more paid"). Decide with the client whether this is literally 10, or `min_players - 2` (which gives 10 for 6-a-side, 8 for 5-a-side, 12 for 7-a-side). **Default to 10 for now** (the doc is explicit).

**Files to change:**
- Migration: add `confirm_threshold smallint` to `bookings` (default 10, set at hold time)
- `apply_share_payment()`: change `total >= k.price` to `paid_count >= k.confirm_threshold`
- `hold_slot()`: set `confirm_threshold` (10, or derived from format if the client clarifies)
- Tests in `database.test.mjs`: update threshold assertions

#### 1c. Upfront pricing = price / 10

Currently: `share = ceil(price / min_players)`. For a 6-a-side ৳5,000 slot, that's `ceil(5000/12) = ৳417`.

Client wants: everyone pays `ceil(price / 10) = ৳500` upfront. At settlement:
- 12 paid → each owes ৳417, so ৳83 back per person
- 11 paid → each owes ৳455, so ৳45 back
- 10 paid → each owes ৳500, nothing back
- 9 or fewer → released, full refund

**Files to change:**
- `hold_slot()`: `share = ceil(price / 10)` (or `ceil(price / confirm_threshold)`)
- `settle_shared_slots()`: compute fair share = `ceil(price / paid_count)`, refund `share - fair_share` per person as cash-back (not points)
- This is different from the current rebate (which is points for extra players above min). The new model refunds the **difference as cash** (or the way they paid), not as points. Only the substitute split (phase 2) produces points.
- Update `Refund.reason` to include `'settlement'` or reuse `'filled'`

### Verification

```bash
npm run test:db       # all 312+ rules green, plus new lane/threshold/pricing rules
npm run test:api      # shared slot API tests
npm run typecheck     # no type errors
npm run lint
```

Add at least these test cases to `database.test.mjs`:
- PLANNED lane: checkpoint fires 24h before kick-off
- SHORT NOTICE lane: checkpoint fires halfway, clamped to curfew
- KICK-OFF lane: checkpoint fires 30 min after hold
- 10 paid = confirmed, 9 paid at checkpoint = released
- Upfront ৳500, 12 paid, settlement refunds ৳83 each

### What NOT to touch in phase 1

- Substitute split (phase 2)
- Late joiners (phase 2)
- No-show / owner penalties (phase 3)
- Points expansion (phase 4)
- Matching / map (phase 5)
- The `'whole'` booking mode — it stays as-is

---

## Phase 2 — Settlement and joining rules

**Goal:** Substitute revenue split, late-joiner pricing, and QR check-in gating points.

**Branch:** `feat/settlement-v2`

**Depends on:** Phase 1 merged to `development`.

### What to change

#### 2a. Substitute seat split: 75% squad points / 25% LineUp

A "substitute" is any player above the `confirm_threshold` (10). Their seat revenue:
- 75% → distributed as squad points to the other players (or the booker — clarify with client)
- 25% → LineUp revenue

**Files to change:**
- `settle_shared_slots()`: after computing the fair share, the extra money (from players 11, 12, etc.) is split 75/25 instead of 100% to players
- Wallet ledger: new kind `'lineup_fee'` or similar for the 25% (or an internal ledger — the wallet is per-player; LineUp's cut may just be a row in a `revenue` table)
- New table or column for LineUp revenue tracking
- `apps/mobile/src/data/domain.ts`: update `Share.rebate` semantics (now 75% of substitute's contribution, not 100%)

#### 2b. Late joiner half-price after 15 minutes

After kick-off + 15 minutes, a new joiner pays half the fair share.

**Files to change:**
- New SQL function `late_join_share(booking_id)` → half of `ceil(price / paid_count)`
- New entry point: probably a variant of `request_seat` / `apply_share_payment` that checks `now() > slot_start + 15 min`
- The late joiner's payment: "The owner gets none of it" (doc says owner's full price is already paid). So late-join money goes to: squad points (75%) + LineUp (25%), same as substitute split
- App UI: show "Half price: ৳X" after 15 min

#### 2c. QR check-in gates substitute points

Currently `settle_shared_slots()` runs at kick-off. Change: substitute points are awarded only after the substitute checks in (QR scan at the turf).

**Files to change:**
- `settle_shared_slots()`: split into two steps:
  1. At kick-off: compute the settlement, refund the upfront difference to everyone
  2. After check-in: award substitute points per checked-in substitute
- Or: keep settlement at kick-off but mark substitute points as `pending`, then release on check-in
- `booking_shares`: add `checked_in boolean default false`
- The `tick` job or a realtime trigger on `booking_players.checked_in` releases pending points

### Verification

```bash
npm run test:db       # new rules for substitute split, late join, check-in gating
npm run test:api
npm run typecheck && npm run lint
```

Test cases:
- 12 paid, 2 substitutes: 75% of substitute money → points to squad, 25% to LineUp
- Late joiner after 15 min pays half
- Substitute points pending until QR check-in; no check-in = no points

---

## Phase 3 — Penalties and enforcement

**Goal:** No-show penalties and owner late-cancel penalties.

**Branch:** `feat/penalties`

**Depends on:** Phase 2 merged to `development`.

### As built (2026-12-04, migration 018)

- **Refunds wait for check-in.** A gateway refund can't be clawed back, so `settle_shared` now parks each non-substitute's refund in `booking_shares.pending_refund`. Check-in (`release_sub_points`, called by `check_in`/`mark_arrived`/settlement) pays it. A guest's refund is still paid at kick-off to whoever paid for them, since guests can't check in.
- **`detect_no_shows()`** (in the `tick` job) runs once per settled game when check-in closes (kick-off + 75 min, the `check_in` window). It sets `booking_shares.no_show`, sends a no-show's waiting refund 75% as points to the players who turned up and 25% to `lineup_revenue` (`kind = 'no_show'`), and sends unreleased substitute points to LineUp. It then recounts `profiles.reliability` (turned up ÷ paid, shared games only), which the app now shows on player cards.
- **Late cancel = declining a *confirmed* game** (past the checkpoint, or filled before it). Every paid seat gets `ceil(share / 10)` bonus points (wallet kind `'bonus'`). The turf gets `turfs.demoted_until = now + 14 days` (stacks), which the Play tab uses to list it after the others. The demotion expires on its own, so there's no decay job.
- Demo mode: `declineHold` demotes the turf; no-shows are server-only (demo already skips check-in gating since phase 2).
- Defaults awaiting the client: bonus amount (Q5), the 14-day demotion, and that reliability counts shared games only.

### What to change

#### 3a. No-show: no refund + reliability score drops

A player who paid but didn't check in (by game end) = no-show.

**Files to change:**
- New SQL function `detect_no_shows(booking_id)`: after game ends, find paid players not in `checked_in_ids`
- `settle_shared_slots()` or a new `penalize_no_shows()`: no refund of upfront difference for no-shows; their excess goes to the squad/LineUp split instead
- `profiles` or `player_stats`: add a real `reliability` score (currently static). Computed as `(games_checked_in / games_paid) * 100`
- The `tick` job: detect no-shows after game ends, update reliability
- App: show reliability on player cards (already displayed, just needs real data)

#### 3b. Owner late-cancel: bonus points + search drop

If an owner cancels (declines) a hold **after the checkpoint**, they pay a penalty:
- Bonus points to every player who paid (amount TBD — suggest the platform fee equivalent)
- Owner's turf drops in search ranking

**Files to change:**
- `decline_hold()`: if `now() > checkpoint_at`, distribute bonus points to paid players
- `turfs` table: add `search_penalty integer default 0` or a `reliability` score
- `visible_turfs()` or the world query: factor in penalty when ordering
- The `tick` job or a decay function: penalty fades over time (e.g., -1 per week)

### Verification

```bash
npm run test:db       # no-show detection, reliability update, owner penalty
npm run test:api
npm run typecheck && npm run lint
```

Test cases:
- Player paid, not checked in after game → no refund, reliability drops
- Owner declines after checkpoint → bonus points to players, search penalty applied
- Owner declines before checkpoint → no penalty (existing behavior)

---

## Phase 4 — Points expansion

**Goal:** New earning rules (streaks, referrals, MVP), new spending categories (fee waivers, priority seats, kits, tournament entry), and 12-month expiry.

**Branch:** `feat/points-v2`

**Depends on:** Phase 3 merged (reliability needed for some earn rules), but could start in parallel if careful.

### As built (2026-12-04, migration 019)

- **Earning** is wallet kind `'reward'`. `award_turnout_points()` runs in `tick` after `detect_no_shows`, once per judged game (`bookings.points_at`): 10 for turning up, 20 more for joining someone else's KICK-OFF lane game, a streak bonus on the week's first game (10 × weeks in a row, from week 2, capped at 5), and 100 to your referrer when you turn up for your first game. MVP: 25 to `games.best_id` when the result is confirmed (`finalize_game`, now once only). Games judged before 019 pay nothing. All amounts are in `points_for()`: defaults until the client answers Q6.
- **Referrals:** `set_referrer(handle)` / `POST /api/identity/referrer` / store `setReferrer`, once, before your first game. The wallet has an "Invited by a friend?" sheet. `referred_by` isn't loaded back to the app, so the button returns after a restart (the server refuses a second answer).
- **Spending:** nothing new. Shares and tournament entry already take points (`pay_with_wallet`), and kits are on the turf shop's shelf (seed "Kit set") with drinks. Priority seats wait on Q7.
- **Expiry:** earned points (`reward`, `bonus`, `sub_split`) expire after 12 months; bought points and refunds never do. Spending counts against earned points first. `expire_points()` runs in the daily `payouts` job and writes a negative `'expired'` row; the wallet shows "N points expire this month" (`pointsExpiringSoon`, the twin of `points_expiring`).
- Demo mode: no turnout/MVP points (server-only, like no-shows); referral validates against loaded handles.

### What to change

#### Earning

| Rule | Trigger | Amount (TBD) |
|------|---------|-------------|
| Playing | Game finished + checked in | Small fixed amount |
| Substitute in your game | A substitute checks in to your booking | From the 75% split (phase 2) |
| Filling late seats | You joined a KICK-OFF game | Bonus |
| Streaks | N consecutive weeks with a game | Escalating bonus |
| Referrals | A referred player's first paid game | One-time bonus |
| MVP | Voted best player in a game | Fixed amount |

#### Spending

| Category | How |
|----------|-----|
| Fee waivers | Pay share with points (already works for `pay_with_wallet`) |
| Priority seats | Deduct points on request approval (new) |
| Drinks | Already works (shop + vending) |
| Tournament entry | Deduct points on registration (new, `enter_tournament` function) |
| Kits | New shop category or a separate redemption flow |

#### 12-month expiry

- New job (`expire_points`): monthly, expire ledger entries older than 12 months whose balance hasn't been used
- Or: each ledger entry gets an `expires_at` and the balance query excludes expired ones
- Show "X points expiring this month" in the wallet

### Verification

```bash
npm run test:db
npm run typecheck && npm run lint
```

---

## Phase 5 — Matching and map

**Goal:** Google Maps SDK, auto-join, half-squad pairing. This is SOLO-PLAY.md phases 4–6, now aligned with the client's architecture.

**Branch:** `feat/matching`

**Depends on:** Phase 1 at minimum (lane logic affects what shows on the map).

### As built (2026-12-04, migration 020)

- **Google map:** already built before this phase. `components/googleMap.native.tsx` (react-native-maps, `PROVIDER_GOOGLE`, Floodlit map styles, radius circle) and the SVG fallback on web; keys come from `app.config.js`. Nothing changed here.
- **Auto-join** is a saved search (`auto_joins`: a night, a format or any, a centre rounded to about a km, 2/5/10/20 km, up to 5 friends). `save_auto_join` / `POST /api/matchmaking/auto-joins` / store `saveAutoJoin` tries straight away; `fire_auto_joins()` in `tick` tries the rest and expires searches whose night is over. It **asks** for you (`ask_seat`, the body of `request_seat` for anyone): the booker still approves every request, per the decided rule. One search fires once; at most 3 waiting each. Cancel: `cancel_auto_join` / `POST /auto-joins/:id/cancel`.
- **Half-squad pairing** is an auto-join with 4 or 5 friends (your connections). It only matches a game with room for the whole party (`lobbies.needed >= 1 + friends`) and prefers the game it fills most, then the nearest, then the earliest. So a half-squad pairs with the half holding the slot. The ask carries `seat_requests.party`; the booker's yes fires trigger `seat_party`, which gives each friend a pre-approved invite to pay their own share (30-minute window, as usual).
- **Push to the booker** (migration 021): every ask, by hand or by a saved search, pushes the booker straight away ("Rahim and 4 friends want to join", opens My requests). `fire_auto_joins()` now returns the ids of the asks it made; the API also runs it right after a slot is held, so a waiting search asks within seconds, not at the next 5-minute tick. `EXPO_PUSH_ACCESS_TOKEN` is optional (only for Expo's enhanced push security).
- App: Play now has "Coming with friends" (chips of your connections); with friends picked its action is "Find a game for us". The deck's empty state offers "Ask for me when one opens". My requests lists searches under "Looking for a game" with Stop. The booker's request card says "Brings N friends". Demo mode runs the same matcher (`autoJoinMatch` in `data/solo.ts`) on save and in `soloTick`.
- Not built: two half-squads that both have no slot yet aren't paired (one of them has to hold a slot first); shared slots still aren't pins on the map (the deck lists them).

### What to change

This phase is already designed in [docs/SOLO-PLAY.md](SOLO-PLAY.md) phases 4–6. The client's doc confirms the plan:

- **Google Maps:** replace the SVG map with a real map SDK showing games near you
- **Auto-join:** a saved request that fires when a matching game appears
- **Half-squad pairing:** two groups of 5–6 matched into one game

**Files:** `apps/mobile/src/app/(player)/play.tsx`, `components/map.tsx`, new `auto-join` SQL + API, new `pairing` logic in the matchmaking module.

See SOLO-PLAY.md for the full spec. The only new thing from the client's doc is confirming this is in scope.

---

## Session handoff protocol

Each session should:

1. Read this file and the phase it's starting.
2. `git checkout development && git pull` — start from the latest.
3. Cut the phase's branch: `git checkout -b feat/<branch-name>`.
4. Implement, following the files-to-change list.
5. Run verification: `npm run check` (typecheck + lint + test:db + test:iot + test:api).
6. Merge to `development` when green.
7. Note anything that changed from the plan in this file (update the phase's section).

### Open questions for the client

These are ambiguities in the document. Each phase notes where it matters, but the session should ask the user (who relays to the client) if the default is wrong:

1. **Confirmation threshold:** Is it literally 10 for all formats, or scaled per format (8 for 5-a-side, 10 for 6-a-side, 12 for 7-a-side)?
2. **"Manager covers" in KICK-OFF lane:** What does this mean mechanically? The manager pays all remaining shares? A new `cover_gap()` function?
3. **Substitute definition:** Players above the threshold (10), or players above `min_players` for the format?
4. **Late joiner money destination:** 75/25 split like substitutes, or a different split?
5. **Bonus points for owner late-cancel:** How much? A fixed amount, or proportional to the slot price?
6. **Points earning amounts:** The doc lists categories but not amounts. Need a schedule.
7. **Priority seats:** What does this mean? Earlier access to request a seat? A reserved spot?
8. **Auto-join approval:** Does "auto-join" mean auto-*ask* (built: the booker still approves), or should a matching player be seated without the booker's yes?
9. **Half-squad pairing with no slot:** Should two waiting half-squads be paired by LineUp holding a slot for them (who pays the first share?), or is pairing only into a slot one half already holds (built)?
