# Shared slots and solo play: split payments, requests, pools and the map

Status: **phases 1–3 built** (2026-11-23): shared slots, requests and cash-back refunds on the server (migration 012, `test:db`), and the app's split booking, Play now deck, requests and owner views in both modes. **Not built yet:** the Google map (phase 4), teams, pools and Fill seats (phase 5), and push (phase 6). Nothing has run against hosted Supabase or a gateway sandbox yet. The [build contract](#build-contract-phases-13) records what was built and where it differs from the first draft below. Read this before touching bookings, lobbies or matchmaking for this feature.

## The idea in one paragraph

One player books a turf slot by **paying only their share** (the slot's price ÷ the minimum number of players). The slot is **held** straight away; the turf owner doesn't have to accept it. The money sits with **LineUp**, not the turf. The booker invites people, and solo players ask to join through a swipe deck. **The booker approves every request.** Everyone who's approved pays the same share. The full price must be collected **within 48 hours of the first share being paid**. When it is, the slot is confirmed and LineUp pays the turf owner the next working day. If it isn't, the hold ends and **everyone gets their money back to the way they paid** (cash back). The booker can raise the **maximum number of players**. Extra players pay the same share too, and **only that extra money** comes back to everyone as **points** (৳1 each), usable at the drinks machine or for the next booking. LineUp takes no fee. Players then split into teams. When there's no slot to join, a solo player can start a **pool**. All of it sits on a **Google map** of what's on within a radius you choose.

## Worked example (the rule everything else follows)

A 7-a-side slot on **Mon 30 Nov, 8 pm**, price **৳2,100**. A 7-a-side game needs at least **14 players** (2 × 7).

| When | What happens | Money held by LineUp | Turf owner sees |
| --- | --- | --- | --- |
| Fri 20 Nov, 8 pm | Rafi books and pays his share: ৳2,100 ÷ 14 = **৳150** | ৳150 | *Held via LineUp · 1 of 14 paid · ৳150 of ৳2,100 · confirm by Sun 22 Nov, 8 pm* |
| 20–21 Nov | Rafi invites friends and approves solo requests. Each pays ৳150 | ৳150 → ৳2,100 | progress updates live |
| Sat 21 Nov | The 14th player pays → **confirmed**, inside the 48 hours | ৳2,100 | *Confirmed · paid in full via LineUp · ৳2,100 paid to you Sun 22 Nov* |
| Sun 22 Nov | LineUp pays the owner ৳2,100 (the next working day, Sun–Thu) | ৳0 | *Paid ৳2,100* in Statements |
| 22–30 Nov | Rafi raises the maximum to **16** and approves 2 more. They pay ৳150 each | ৳300 extra | nothing changes for the turf |
| Mon 30 Nov, kick-off | 16 played, so the fair share is ৳2,100 ÷ 16 = ৳131.25. Each player gets the difference back: the ৳300 extra ÷ 16 = 18.75 → **18 or 19 points each**. The first 12 to pay get 19, the rest 18, so all ৳300 is handed back | ৳0 | — |

**If only 11 had paid by Sun 22 Nov, 8 pm:** the hold ends, the slot goes back on sale at the turf, and all 11 get **৳150 back the way they paid** (bKash to bKash, card to card, points to points). Nothing is turned into points.

The money rule: **everyone pays the same share up front: the price ÷ the minimum number of players, rounded up.** At kick-off, anything collected above the price (and only that) is split equally across everyone who paid, as points. Rounding leftovers go to whoever paid earliest, so nothing is kept back. So **everyone ends up paying the same: the price ÷ the number of players**, and the more people play, the cheaper it gets. The deck and the slot screen show this live: *"16 playing. You'll get about 18 points back after kick-off."*

## The rules

#### Seats and people

- Minimum players = 2 × format: 5-a-side 10, 6-a-side 12, 7-a-side 14.
- The booker can set the **maximum** at any time, between the number already in and the minimum + 8 (for subs). It starts equal to the minimum.
- **The booker approves every request.** There is no instant join for strangers. A booker's own invite counts as approval.
- **Approved isn't in yet. Paid is in.** Once approved, you have **30 minutes** to pay (or until the deadline, if that's sooner), or the seat goes back.
- A player can pay for **an extra seat for a friend** who isn't on LineUp (a guest). This is also how a group closes the last gap before the deadline.

#### Deadline

- The deadline (`pay_by`) is **48 hours after the first share is paid**, the same for every turf. The clock starts when the booker's own ৳150 settles, not when the booking row is created.
- When the slot starts sooner than that, the deadline is **2 hours before kick-off**. For example, a slot held at noon for 9 pm tonight must fill by 7 pm.
- So a slot can be held days or weeks ahead, but it must fill within 2 days or go back on sale. Nobody can squat on a turf's best slot for ৳150.
- Reminders go out at 24 h, 6 h and 1 h before the deadline when the slot isn't full yet: *"3 seats to go. Share the link or pay for a friend."*
- **Not full at the deadline:** the hold ends, the slot goes back on sale at the turf, and **everyone's share is refunded the way they paid it** (cash back, see Refunds).

#### Refunds

- **Only the extra players' money becomes points** (the rebate at kick-off). Every other refund goes back **to the way it was paid**: bKash to bKash, card or SSLCommerz to the same card or account, points to points.
- This applies to: a slot that missed its deadline, a slot the turf declined, the booker cancelling before confirmation, a player leaving before confirmation, a seat given up and taken by someone else, and a payment that arrives after the seat already filled.
- SSLCommerz and bKash refunds go through their refund APIs, sent by the `refunds` job and retried until the gateway confirms. A **Bangla QR** payment has no refund API until we have an acquirer, so staff refund it by hand and mark it done. The player sees *"Refund on its way: ৳150 to your bKash"* → *"Refunded"*.

#### Leaving and cancelling

- **Before it's confirmed:** a player can leave and gets their share back (cash back). The booker can cancel the whole slot, and everyone is refunded.
- **After it's confirmed:** no refunds. You can **give up your seat**: if the booker approves someone to replace you and they pay, your share comes back to you (cash back).
- The turf doesn't approve holds. It **can decline** one only as an exception (closed, maintenance), with everyone refunded in full. If the slot had already been paid out, the payout is taken off the turf's next one.

#### Payouts to the turf

- Each slot pays the full price out once, on the **next working day after it's confirmed and fully paid**. Bangladesh working days are Sunday to Thursday; public holidays can be added later. LineUp takes no fee.
- Only to a turf whose owner KYC is approved. Otherwise the payout waits as *"Held: finish verification"*.
- For now, LineUp staff send the payout by bank or bKash merchant and mark it sent. The owner sees each one in Statements.

## What already exists (build on it)

| Piece | Where | How it's used now |
| --- | --- | --- |
| One booking per slot (`bookings_one_per_slot`) | `001_schema.sql` | A held slot is a real booking row, so nobody else can take the slot |
| `book_slot`, `cancel_booking` (refunds to points), `mark_booking_paid` | `003_functions.sql` | `book_slot` grows a "shared" path. Cancelling refunds every share |
| Lobbies: `size`, `needed`, `wants`, `level`, `note`, `split_per_head`, `hold_until`, `booking_id` | schema, `host_lobby`, `join_lobby` | The lobby becomes the **public listing** of a held slot (what decks and the map show). `join_lobby`'s instant join is replaced by request → approve → pay |
| Payments: `payment_quote`, `start_payment`, `settle_payment`, `apply_payment`, `pay_with_wallet` | `003`, `006`, `009` | A new purpose, `share`. Pay by SSLCommerz, bKash or points |
| Points ledger, with the `split` and `refund` kinds already allowed | `wallet_ledger` | Rebates for extra players are `split`. A refund of a share paid with points is `refund` |
| `payment_status` already has `refunded` | `001_schema.sql` | Marks a gateway payment that was refunded. Nothing calls a gateway's refund API yet |
| The `refunds` job (stuck vends → points) | `011_jobs.sql`, `jobs` module | Also sends the gateway refunds for shares and retries them |
| Owner KYC, Statements | `005`, `owner/statements` | Gate payouts on KYC. Show payouts |
| Scheduled jobs (`tick`) | `011_jobs.sql`, `backend/src/modules/jobs` | Deadlines, expiries, rebates at kick-off, payouts falling due, reminders |
| Turf coordinates, `playerSpot` (players show at their area, never their address), `travel()` | schema, `data/nearby.ts` | The map and distances |
| Play tab with the SVG map and radius zoom | `(player)/play.tsx`, `components/map.tsx` | Gets the Google map |
| Blocks are checked on join | `join_lobby` | Must also hold for requests, invites and pools |

Not there yet: shares, holds, deadlines, payouts, **gateway refunds** (SSLCommerz and bKash both have refund APIs, but `backend/src/lib/sslcommerz.ts` and `bkash.ts` don't call them), requests with approval, pools, push tokens, a server-side nearby query, a real map SDK.

## Build contract (phases 1–3)

What the backend exposes, so the app and the refund sender build against the same shapes. This is where the plan below was tightened while building it.

#### Tables (migration `20261123000012_shared_slots.sql`)

- **`bookings`** gains `mode` (`whole` | `shared`), `hold_status` (`pending` = booker's share not paid yet, 15 min · `held` · `confirmed` · `released`), `format`, `min_players`, `max_players`, `share`, `held_at`, `pay_by`, `confirmed_at`, `released_at`, `release_reason` (`unpaid` | `deadline` | `cancelled` | `declined`), `release_note`, `settled_at`. `visible_bookings()` returns them too.
- **`lobbies`** gains `shared boolean`. A shared slot's lobby is its public listing: `size` = max players, `needed` = open seats (0 when full), `split_per_head` = the share, `hold_until` = `pay_by`, `booking_id` set from the start, `status` `open` until kick-off (then `booked`) or release (`cancelled`). Paid players (not guests) are in `lobby_players` and `booking_players`.
- **`booking_shares`**: `id, booking_id, profile_id (null if the account was deleted), guest_name, request_id, amount, payment_id, status, pay_until, paid_at, rebate, refund_reason, created_at`. Status: `pending` (approved, not paid) · `paid` · `given_up` (paid, confirmed slot, offered to a replacement) · `lapsed` (not paid in time) · `refunding` · `refunded`. Seen by the payer and by anyone who can see the booking.
- **`seat_requests`**: `id, lobby_id, booking_id, profile_id, kind (ask | invite), status (pending | approved | declined | expired | withdrawn | filled), note, expires_at, decided_at, created_at`. Seen by the asker and the booker. An ask waits 2 hours (or until the deadline). Approving one ask withdraws the player's other pending asks for the same night.
- **`refunds`**: `id, payment_id (unique), share_id, profile_id, amount, reason (deadline | declined | cancelled | left | replaced | filled | late), via (sslcommerz | bkash | manual), status (queued | sending | sent | done | failed), attempts, gateway_ref, last_error, next_try_at, created_at, sent_at, done_at`. Seen by the payer. Points-paid shares never get a row: they go straight back as a `refund` ledger entry.
- **`payouts`**: `id, turf_id, booking_id (unique), amount, due_on, status (due | held | sent | cancelled | clawed_back), method, reference, sent_at, sent_by, created_at`. Seen by the turf's staff. `held` = the turf's KYC isn't verified yet.
- `payment_purpose` gains `share`; a share payment's `ref_id` is the share id and its `turf_id` is null (LineUp holds the money, so it isn't in the turf's payments). The ledger gains kind `share`.

#### SQL functions (granted to signed-in players)

`hold_slot(t, n, h, format?, level?, wants?, note?) → (booking_id, lobby_id, share_id, amount)` · `request_seat(l, note?) → request id` · `withdraw_seat_request(r)` · `answer_seat_request(r, approve) → share id | null` · `invite_to_slot(l, p) → request id` · `set_max_players(b, n)` · `leave_slot(b)` · `give_up_seat(b)` · `pay_for_friend(b, guest) → share id` · `cancel_booking(b)` (on a shared slot before confirmation: releases it and refunds everyone) · `decline_hold(b, reason)` (turf staff).

Server only (jobs and staff): `release_shared_holds()`, `settle_shared_slots()`, `refresh_payouts()`, `due_payouts(on)`, `mark_payout_sent(id, method, ref, by)`, `claim_refunds(n)`, `refunds_to_check(n)`, `refund_sent(id, ref)`, `refund_done(id, ref)`, `refund_failed(id, error, retry)`, `mark_refund_done(id, ref)` (manual).

#### HTTP

```text
POST /api/matchmaking/slots                    { turf, night, hour, format?, level?, wants?, note? } → { booking, lobby, share, amount }
POST /api/matchmaking/slots/:booking/max       { players }
POST /api/matchmaking/slots/:booking/leave     before confirmation, cash back
POST /api/matchmaking/slots/:booking/give-up   after confirmation
POST /api/matchmaking/slots/:booking/friend    { guestName } → { share }
POST /api/matchmaking/slots/:booking/cancel    the booker, before confirmation
POST /api/matchmaking/lobbies/:lobby/requests  { note? } → { id }
POST /api/matchmaking/lobbies/:lobby/seat-invites { player } → { id }
POST /api/matchmaking/requests/:id/answer      { approve } → { share | null }
POST /api/matchmaking/requests/:id/withdraw
POST /api/turfs/:turf/holds/:booking/decline   { reason }
```

Pay a share like anything else, with `purpose: 'share'` and `ref: <share id>`: `POST /api/wallet/pay` (points), `POST /api/payments/initiate` (SSLCommerz) or `POST /api/payments/bkash/initiate`.

`GET /api/world` adds `openSlots` (from `slot_listings(since, until)`: every open shared listing tonight to 14 nights ahead, plus any the caller has a seat or an ask in, whatever happened to it, with the slot's public state: `hold_status`, `price`, `min_players`, `max_players`, `share`, `pay_by`, `release_reason`, `release_note`, `paid_seats`), `shares`, `seatRequests`, `refunds` (the caller's) and `payouts` (an owner's).

Choices made while building, beyond the first draft:

- A slot can be split only 3 hours or more before kick-off (the 2-hour cut-off plus an hour to fill). Closer than that, book the whole slot.
- One unpaid hold per person at a time.
- An ask waits 2 hours, or until the deadline. Approving one withdraws the player's other waiting asks **for the same night** (not every night).
- When the last seat is paid, anyone approved but unpaid hears "Filled up" and their seat lapses. A payment that still arrives is refunded the way it came.
- After confirmation, a newcomer always takes the oldest given-up seat first, and its owner is refunded. A given-up seat nobody took counts as paid at kick-off.
- Invites are capped at 30 an hour per slot.
- Refunds whose gateway call had no answer are checked with the gateway, never sent again blind. An SSLCommerz one that can't be checked goes to staff.

## Designing it to feel effortless (ADHD-friendly rules)

1. **One decision per screen.** A card is one yes or no. The deck holds at most 10 cards, best first.
2. **Zero-form start.** Play now opens already filled in from your profile: *Tonight · within 10 km · MID*. One tap shows the deck.
3. **One price, said once.** Every card says *"৳150 to play"* and, in smaller type, *"less if more join, paid back as points"*. Nothing to work out.
4. **No waiting in limbo.** Requests show a countdown and what happens next. They expire on their own. A player can have up to **3 open requests**: the first approval wins, and the others are withdrawn for them. Once approved, a big countdown: *"Pay ৳150 in 28 min to keep your seat."*
5. **Show time, not timestamps.** *"Kick-off in 2 days 4 h"*, *"Leave by 7:25"*. The 48-hour clock is the most important number on a held slot, so it sits right under the money bar: *"1 day 20 h left to fill it"*.
6. **Visible progress.** Seat dots plus a money bar: ●●●●●●●●●○○○○○ *9 of 14 paid · 5 to go*. **Money worries answered up front:** next to every Pay button: *"If it doesn't fill by Sun 8 pm, you get ৳150 back to your bKash."*
7. **Instant, kind feedback.** A haptic plus a status in words on every swipe and payment. A decline never names anyone: *"Rafi filled the game. Here are 3 more near you."*
8. **Undo.** Every swipe has a 5-second Undo.
9. **No dead ends.** An empty state always gives a next step: look further → start a pool → *tell me when a slot opens near me*.
10. **Buttons as well as swipes.** Every swipe has a matching button. *Ask to join* is the deck's one volt action. Screen readers use the buttons, and reduced motion fades the cards instead of flinging them.
11. **Few, useful nudges:** request answered · pay within 30 min · slot confirmed · deadline coming (if not full) · *Still coming?* 90 min before kick-off · points back after the game.
12. **Trust at a glance.** On a player card: *Played 14 · turned up to 14*, mutual connections. On a slot card: the booker, level, *Needs a MID*, and why it was suggested.

## The flows

### 1. Booker: hold a slot by paying a share
1. Pick a turf slot (the existing `turf/[id]`). New choice: **Pay the whole slot** (as today) or **Split it: pay your ৳150 now**.
2. Pay the share. The slot is held, and a listing (lobby) is created with the level, positions wanted and a note.
3. The slot screen (`lobby/[id]`) shows the money bar, the deadline countdown, **Invite**, **Share link**, **Requests (3)**, **Max players**, **Pay for a friend**, and **Make teams** once the minimum has paid.

### 2. Solo player: Play now → deck → request → pay
1. **Play now** (volt, Play tab) → `solo/index` (*Now / Tonight / Tomorrow / Pick*, radius *2 · 5 · 10 · 20 km*, position, format: all prefilled) → **Show me games**.
2. **Deck** (`solo/deck`). A card shows the turf, distance and travel time, kick-off, seat dots, *৳150 to play*, level, positions wanted, the booker, and why it was suggested. Swipe right means **Ask to join**; left means **Skip** (hidden tonight).
3. **My requests** (`requests`): *Waiting · 12 min left* → *Approved: pay in 28 min* (**Pay ৳150**) → *You're in* / *Filled up* / *Expired*.
4. Once paid: the game chat opens, and you check in at the turf as today (`pass`).

### 3. Booker: approve requests, fill seats

- **Requests deck** (`lobby/[id]/requests`): one person per card. Swipe right to approve, left to decline. Shortcut: **Approve the best N**, for the seats left. The booker can approve more people than there are seats, because the first to pay get them, and the others see *"Filled up"*.
- **Fill seats**: send invites to the best-matching nearby players who said **I'm free**, in waves (2× the open seats, then the next wave after 10 min). An invite is pre-approved: tap **Pay ৳150 to join**.

### 4. Make teams

- **Balance teams** (one tap): splits everyone into Team A and Team B, spreading positions and levels evenly. Then drag to swap, or **Captains pick** instead. The booker locks the teams. They feed the existing game sides (A/B) the referee and the stats already use.

### 5. Pools: when there's no slot to join

- **Start a pool**: a time window, an area plus radius, format and level. Joining is free, with no money until there's a slot. Blocks apply. It shows as a pool pin and on decks.
- **I'm free** is a private pool of one. It isn't shown on the map. It only makes you reachable by Fill seats.
- When a pool reaches the minimum number of players, the creator gets **3 suggested slots** (free, in the window, nearest the pool's middle, cheapest first). **Hold this slot** charges the creator's share and turns the pool into a held slot with everyone **pre-approved**. They each get *"Pay ৳150 by …"*. The normal deadline rules apply from there.

### 6. Turf owner

- In `owner/index`, a held slot shows *Held via LineUp*, the progress and the 48-hour deadline. The owner doesn't accept holds. **Decline** (with a reason) is tucked away as an exception, for when the turf is closed or under maintenance. It shows *Confirmed: paid in full via LineUp* once full, and *Released: back on sale* if it fails.
- **Statements** add *LineUp payouts*: due date, amount, sent or held, with the reference number.
- The owner never handles a player's money for these slots, and **Mark paid** doesn't apply to them.

### 7. The map

- The Play tab's map becomes a **Google map** on iOS and Android, using `react-native-maps` with `PROVIDER_GOOGLE` on both. It works in Expo Go for development; keys are only needed for builds. `expo-maps` was ruled out because it uses Apple Maps on iOS. Web keeps the existing SVG map, because react-native-maps has no web build. It's a platform split (`components/googleMap.native.tsx` / `googleMap.tsx`) with the same props: `center`, `radiusKm`, `pins`, `onPinPress`.
- A radius circle around you (GPS, or your area's centre) with **2 · 5 · 10 · 20 km**, starting at **10 km**. Pins are labelled in words: *slot "5 seats · ৳150"*, *pool "6/14"*, *free turf*, *full turf* (a small dot). The list below the map always matches the circle. Tapping a pin opens the same card as the deck. Players are never pins at their real location.
- A dark Floodlit `customMapStyle`. Keys: enable the Maps SDK for Android and for iOS in Google Cloud, restricted to the package/bundle id and SHA-1. `app.json` can't read env vars, so add an `app.config.js` that reads `GOOGLE_MAPS_ANDROID_KEY` / `GOOGLE_MAPS_IOS_KEY`. Don't call the Directions or Places APIs; travel time stays the local `travel()` estimate.

## Data model (migration `012_shared_slots.sql`)

```sql
-- A booking can be paid whole (today) or shared
alter table bookings add column mode text not null default 'whole' check (mode in ('whole','shared'));
alter table bookings add column hold_status text check (hold_status in ('held','confirmed','released'));  -- shared only
alter table bookings add column min_players smallint, add column max_players smallint;
alter table bookings add column share integer;            -- ceil(price / min_players), fixed at hold time
alter table bookings add column held_at timestamptz;      -- when the booker's share settled: the 48 h clock starts
alter table bookings add column pay_by timestamptz;       -- least(held_at + 48 h, kick-off - 2 h)
alter table bookings add column confirmed_at timestamptz, add column released_at timestamptz;
alter table bookings add column settled_at timestamptz;   -- rebates paid out at kick-off

-- One row per seat paid (a guest seat has guest_name and the payer's profile)
create table booking_shares (
  id text primary key default gen_random_uuid()::text,
  booking_id text not null references bookings (id) on delete cascade,
  profile_id uuid not null references profiles (id) on delete cascade,
  guest_name text check (char_length(guest_name) <= 40),
  amount integer not null check (amount > 0),
  payment_id text references payments (id) on delete set null,
  status text not null default 'pending' check (status in ('pending','paid','refunding','refunded','given_up')),
  pay_until timestamptz not null,       -- 30 min after approval, or pay_by if sooner
  paid_at timestamptz,
  rebate integer not null default 0,    -- points returned at kick-off
  created_at timestamptz not null default now()
);

-- Asks (player → slot) and invites (booker → player)
create table seat_requests (
  id text primary key default gen_random_uuid()::text,
  lobby_id text not null references lobbies (id) on delete cascade,
  profile_id uuid not null references profiles (id) on delete cascade,
  kind text not null check (kind in ('ask','invite')),
  status text not null default 'pending' check (status in ('pending','approved','declined','expired','withdrawn','filled')),
  note text not null default '' check (char_length(note) <= 140),
  expires_at timestamptz not null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index seat_requests_one_open on seat_requests (lobby_id, profile_id) where status in ('pending','approved');

-- What LineUp owes each turf
create table payouts (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references turfs (id) on delete restrict,
  booking_id text not null unique references bookings (id) on delete restrict,
  amount integer not null check (amount > 0),
  due_on date not null,                 -- next working day (Sun–Thu) after confirmed_at
  status text not null default 'due' check (status in ('due','held','sent','clawed_back')),
  method text, reference text, sent_at timestamptz, sent_by text,
  created_at timestamptz not null default now()
);

-- Cash back: one row per payment to return the way it came (points-paid shares go straight to wallet_ledger instead)
create table refunds (
  id text primary key default gen_random_uuid()::text,
  payment_id text not null unique references payments (id) on delete restrict,   -- one refund per payment, ever
  share_id text references booking_shares (id) on delete set null,
  amount integer not null check (amount > 0),
  reason text not null check (reason in ('deadline','declined','cancelled','left','replaced','filled')),
  via text not null check (via in ('sslcommerz','bkash','manual')),           -- Bangla QR → manual until there's an acquirer
  status text not null default 'queued' check (status in ('queued','sent','done','failed')),
  attempts smallint not null default 0,
  gateway_ref text, last_error text,
  created_at timestamptz not null default now(), done_at timestamptz
);

-- Pools and I'm free (private = true, size = 1)
create table pools ( ... as before: creator, rounded area centre, radius_km, starts_at, ends_at, format, size, level, wants, private, status, lobby_id ... );
create table pool_members ( pool_id, profile_id, joined_at, primary key (pool_id, profile_id) );

-- + an index for every foreign key (test:db checks it), partial indexes for the jobs
--   (bookings where hold_status = 'held', booking_shares where status = 'pending', payouts where status = 'due')
-- + payment_purpose gets 'share' (ALTER TYPE ... ADD VALUE can't be used in the same transaction that adds it; keep it at the top of the file, as 006 did for 'vend')
```

#### Invariants `test:db` must prove:

- A shared slot is confirmed exactly when the paid shares add up to at least the price, and never twice.
- The paid shares never exceed the maximum number of players.
- Rebates add up to the paid total minus the price, to the taka, and are paid once.
- A released or declined slot refunds every paid share exactly once, **the way it was paid**. A gateway payment gets exactly one `refunds` row; a points payment gets one `refund` ledger entry; nothing else becomes points.
- Points (`split`) are only ever created from the surplus above the price, and only at kick-off of a confirmed slot.
- The deadline is never later than 48 h after the first share settled, nor later than 2 h before kick-off.
- Each booking has at most one payout, and only for a confirmed slot.
- Only the booker approves or declines, only the asker withdraws, only the payer leaves, only the turf's staff decline the hold.
- Blocks are refused everywhere.
- Retrying a settled share payment never credits it twice (`settle_payment` idempotency).

### SQL functions (`security definer`, human-readable errors)

| Function | What it does |
| --- | --- |
| `hold_slot(turf, night, hour, level, wants, note)` | Creates the shared booking, the lobby listing, and the booker's pending share. Returns the share to pay. The slot is held only once that share is paid; unpaid after 15 min, it's released. When it settles: `held_at = now()`, and `pay_by = least(held_at + 48 h, kick-off − 2 h)` |
| `request_seat(lobby, note)` / `withdraw_seat_request(id)` | Ask, or withdraw an ask. Max 3 open per player. Blocks checked. Refused once the slot is full or past its deadline |
| `answer_seat_request(id, approve)` | Booker only. Approving creates a pending share with `pay_until` |
| `invite(lobby, player)` / `fill_seats(lobby, count, positions)` | Pre-approved invites. Fill seats picks people from `I'm free` |
| `apply_payment` → `share` branch | Marks the share paid under a lock on the booking. If the seat filled meanwhile, queues a refund the way it was paid. Confirms the slot and creates the payout when the price is reached |
| `refund_share(share, reason)` (internal) | The one place a share is refunded: a points payment becomes a `refund` ledger entry; a gateway payment becomes a `refunds` row for the job; the share is marked `refunding`/`refunded` |
| `set_max_players(booking, n)` | Booker only. Between the number paid and min + 8 |
| `leave_slot(booking)` / `give_up_seat(booking)` | Before confirmation: refund (cash back). After: put the seat up for someone else, refunded when they pay |
| `decline_hold(booking, reason)` | Turf staff only, an exception. Refunds everyone. Claws back the payout if it was already sent |
| `pay_for_friend(booking, guest_name)` | An extra share in the payer's name |
| `make_teams(booking, mode)` / `swap_player` / `lock_teams` | Balance or captains pick |
| `release_unpaid()` · `settle_shared(booking)` · `due_payouts()` · `mark_payout_sent(id, method, ref)` | Jobs and staff: deadlines, rebates at kick-off, payouts |
| `start_pool`, `join_pool`, `leave_pool`, `pool_slots`, `hold_pool_slot` | Pools |
| `nearby(lat, lng, radius_km, from, until)` | Slots with seats, pools and free turf slots: a bounding box, then `metres_between` (already in 005). No PostGIS, so it runs in PGlite |

### Ranking for the deck
`score = closeness + time fit (your availability) + position wanted + level match + urgency (deadline soon, few seats left) + people you know − skipped tonight`. Fixed weights in SQL, and the card shows the top 2 reasons.

## Backend (Express)

New routes in `matchmaking` (slots, requests, pools, nearby/deck) and in `payments` (the `share` purpose through the existing start/settle paths). Each goes in the route table at the top of its `*.routes.ts` and in `backend/MODULES.md`.

```text
POST /api/matchmaking/slots                 { turf, night, hour, level?, wants?, note? }  → { booking, lobby, share }
POST /api/matchmaking/slots/:booking/max    { players }
POST /api/matchmaking/slots/:booking/leave · /give-up · /friend { guest_name } · /teams { mode } · /teams/lock
POST /api/matchmaking/lobbies/:lobby/requests { note? }   · POST /requests/:id/answer { approve } · /withdraw
POST /api/matchmaking/lobbies/:lobby/fill   { count, positions }
POST /api/matchmaking/pools · /pools/:id/join · /leave · GET /pools/:id/slots · POST /pools/:id/hold
POST /api/matchmaking/free { from, until, radius_km } · DELETE /free
GET  /api/matchmaking/nearby · /deck
POST /api/payments/start   { purpose: 'share', ref: <share id>, method }   (existing route, new purpose)
POST /api/turfs/:turf/holds/:booking/decline { reason }
```

- Jobs (`tick`, every minute or so): release unpaid holds and lapsed shares, end slots that miss the 48-hour deadline (queuing their refunds), expire requests and pools, send the next invite wave, settle rebates at kick-off, mark payouts due. A new **`payouts`** job lists what's due today for staff, and `npm run jobs -- --yes payouts` prints it.
- **Gateway refunds:** add `refund()` and a refund status check to `backend/src/lib/sslcommerz.ts` (its refund API takes the bank transaction id) and `backend/src/lib/bkash.ts` (tokenized checkout's refund, which takes the payment id and trxID). Check both against the gateways' current docs and sandbox before writing them. The existing `refunds` job picks up `refunds` rows that are `queued`, sends them, polls `sent` ones until done, and retries failures with backoff. It never sends a payment's refund twice: `payment_id` is unique, and the job claims a row before calling the gateway. `npm run sandbox:gateways` gets a refund step. Manual (Bangla QR) refunds show in the job's status for staff, who mark them done with the reference number.
- Staff mark a payout sent with a small script that uses the secret key (`asServer()`), for now. A web admin screen comes later.
- `/api/world` adds the caller's shares, requests, the requests to slots they booked, their pools, and, for owners, their holds and payouts. Nearby things come from `/nearby`.
- Realtime: add `booking_shares`, `seat_requests`, `pools`, `pool_members` and `payouts`, signals only.
- **Push notifications are needed** for this: payment windows of 30 minutes don't work if you only find out with the app open. Add a `push_tokens` table, `POST /api/identity/push-token`, and a sender used by the jobs and the answer/pay paths.

## App (both modes, per the two-mode contract)

- Store actions, each with a demo version in `useLineUp.ts` and a live one in `sync.ts`: `holdSlot`, `requestSeat`, `withdrawSeatRequest`, `answerSeatRequest`, `inviteToSlot`, `fillSeats`, `payShare`, `payForFriend`, `setMaxPlayers`, `leaveSlot`, `giveUpSeat`, `makeTeams`, `swapPlayer`, `lockTeams`, `declineHold` (owner), `startPool`, `joinPool`, `leavePool`, `holdPoolSlot`, `setFree`, `clearFree`.
- Demo: seed a few held slots at different stages, pools and a payout in `seed.ts`, then `npm run seed:sql`. The mock city answers requests, pays shares and confirms a slot now and then.
- New screens, registered under the right guard in `_layout.tsx`: `solo/index`, `solo/deck`, `requests`, `lobby/[id]/requests`, `lobby/[id]/teams`, `pool/[id]`, `pool/new`. Plus changes to `turf/[id]` (the split choice), `lobby/[id]` (money bar, deadline, max players), `owner/index` (holds) and `owner/statements` (payouts).
- Components: `SwipeDeck`, `SeatDots`, `MoneyBar`, `Countdown`, `UndoToast`, `googleMap.native.tsx` / `googleMap.tsx`.
- Copy: "turf" not "pitch". Points are always labelled, e.g. *"18 points (৳18)"*. Status in words. One volt action per screen.

## Safety and fairness

- Blocks apply everywhere. Declines are private. Max 3 open asks per player. Invites are rate-limited per booker.
- Players are never placed at their GPS position.
- A hold needs a paid share, so nobody can lock a slot for free. An unpaid hold is released in 15 minutes.
- The 48-hour rule stops slot squatting. A ৳150 hold on a popular slot either fills within 2 days or goes back on sale, usually with days left to resell it.
- Cost to watch: cash refunds may cost gateway fees, and the gateway may keep its fee on the original payment. With no LineUp fee, LineUp pays that. Track it per refund (`refunds.amount` vs. what the gateway reports). If it gets large, nudge players to pay with points, which refund for free.

## Phases

| Phase | What | Done when |
| --- | --- | --- |
| **1. Shared slots (backend)** | Migration 012: bookings `shared`, `booking_shares`, `refunds`, `payouts`, the `share` purpose; `hold_slot`, the share settlement, the 48-hour release, `refund_share`, rebates at kick-off, payouts due, decline; SSLCommerz and bKash refunds in the `refunds` job; routes; `test:db` invariants; a smoke:hosted path | Both worked examples (filled → rebates, and missed the 48 h → cash back) run end to end in `test:db` and on hosted, with real sandbox refunds |
| **2. Requests (backend)** | `seat_requests`, ask / approve / decline / withdraw / invite, the pay window, expiry | A solo player asks, is approved, pays and is in. A payment that arrives after the seat filled is refunded the way it was paid |
| **3. App: book, request, pay** | Split it on `turf/[id]`, the slot screen, Play now, the deck, My requests, the booker's request deck, the owner's holds view, payouts in Statements. Demo + live | Both modes run the worked example from the phone |
| **4. Google map** | react-native-maps, keys, radius circle, `/nearby` | The Play tab shows slots, pools and turfs within the radius |
| **5. Teams, pools, fill seats** | Make teams, pools, I'm free, invite waves | A pool becomes a confirmed slot. Teams are balanced and feed the referee's game |
| **6. Push + trust** | Push tokens and the sender, *Still coming?*, turned-up counts | Pay windows and approvals reach a closed app |

Push (6) should land before a public launch: without it, phase 3 only works with the app open.

## Decided

Answered by the user on 2026-11-23:

1. **Share = the slot's price ÷ the default (minimum) number of players**, e.g. ৳2,100 ÷ 14 = ৳150.
2. **Extra players' money goes back to all players equally**, so everyone ends up paying the same.
3. **Only the extra players' money becomes points.** Failed and declined slots, and every other refund, get **cash back** the way they were paid.
4. **Payout to the turf** the next working day after the slot is confirmed and fully paid.
5. **Holds are automatic.** The owner doesn't accept them; it can decline only as an exception.
6. **No LineUp fee.**
7. **Deadline: the full price must be paid within 48 hours of the first player's booking** (not a time before kick-off).
8. **Leaving after confirmation:** no refund unless someone takes your seat. OK for now.

Defaults I chose to fill the gaps (change any of them):

- A slot held less than 50 hours before kick-off must fill by **2 hours before kick-off**, so the deadline never lands after the game.
- A player leaving **before** confirmation also gets cash back, because only extra players' money becomes points.
- Bangla QR refunds are done by hand by staff until there's an acquirer.
