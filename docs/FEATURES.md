# What LineUp does today

Every feature below works in both modes ([ARCHITECTURE.md](ARCHITECTURE.md#demo-mode-and-live-mode-the-two-mode-contract)): in the **demo** on seeded data with no backend, and **live** through the API server (`backend/src`) against Supabase. "Checked on hosted" means `npm run smoke:hosted` ran that path through the API against the hosted project (`tawntsqnrfdphflprwpn`), as a signed-in test user. Nothing has been run on a device build yet (see [ROADMAP.md](ROADMAP.md#do-later-parked-not-forgotten)).

Last updated 2026-11-23 (Day 7).

## Sign-in and accounts (`/api/auth`, `/api/identity`)

| Feature | Live | Notes |
| --- | --- | --- |
| Email: sign in, new account, confirm your email | ✅ checked on hosted | |
| Phone code (OTP) | Code done | Needs an SMS provider in the Supabase dashboard |
| Google and Apple | Code done | Needs the client ids and the Apple bundle id in the dashboard, then a development build |
| Onboarding to player, owner or referee; the role is set once | ✅ checked on hosted | |
| Add an email to a phone account (one profile) | ✅ checked on hosted | |
| Sign out, delete the account | ✅ checked on hosted | Both ask Supabase Auth itself (`requireUserStrict`) |
| Player card: kit, number, area, photo | ✅ checked on hosted | The photo uploads straight to storage at a one-time URL |
| Owner KYC uploads | ✅ checked on hosted | Private bucket |
| Block and report someone | ✅ checked on hosted | |
| Terms consent | ✅ | Recorded at onboarding |

## Players

| Feature | Screens | Live | Notes |
| --- | --- | --- | --- |
| Find a turf, see its slots, book one | `find`, `turf/[id]`, `booking/[id]` | ✅ checked on hosted | |
| Set up the booked game (format, halves) | `booking/[id]/setup` | ✅ | |
| Check in at the turf | `pass`, realtime | ✅ checked on hosted | The pass identifies you to the desk; it can't take money |
| Open games: host, join, leave, cancel, invite, confirm | `host`, `lobby/[id]`, `join/[turfId]` | ✅ checked on hosted | |
| Split a slot: hold it by paying a share, fill it within 48 hours ([SOLO-PLAY.md](SOLO-PLAY.md)) | `turf/[id]`, `lobby/[id]` | ✅ in `test:db`; not on hosted yet | Needs migration 012 on hosted. The booker approves everyone; extra players' money comes back as points at kick-off; every other refund is cash back |
| Play now: a deck of slots to ask to join, my requests, the booker's request deck | `solo/index`, `solo/deck`, `requests`, `lobby/[id]/requests` | ✅ demo; live untested | Bookers get a push for every ask (needs a development build). No pools or teams yet |
| Auto-join: save a search and LineUp asks to join for you when a game opens; bring up to 5 friends (a half-squad) and it finds a game with room for all of you | `solo/index`, `solo/deck`, `requests` | ✅ in `test:db`; not on hosted yet | Needs migration 020 on hosted. The booker still approves; their yes seats every friend ([CHECKPOINT-REWRITE.md](CHECKPOINT-REWRITE.md) phase 5) |
| Cash-back refunds through SSLCommerz and bKash | (job) | ✅ unit tests; sandbox untested | Bangla QR refunds are sent by staff. `npm run sandbox:gateways -- --yes --pay --refund` tries a real one |
| Meet players: ask to connect, accept, team requests | `meet`, `player/[id]` | ✅ checked on hosted | |
| Messages: direct and team chats, read receipts | `messages`, `chat/[id]` | ✅ checked on hosted | New messages arrive by realtime |
| Games: results, confirm a result, pick the best player, stats | `game/[id]`, `match/[id]` | ✅ checked on hosted | Undisputed results count after a day (`tick` job, and pg_cron) |
| My bookings: what you owe, what's coming up, your last 5 played; the tab shows how many seats you still have to pay | `bookings` | ✅ demo; live untested | Reads only what the app already loads; paying stays on `lobby/[id]` |
| Cups: register a team, fixtures | `cups`, `tournament/[id]`, `fixture/[id]` | ⏸ hidden for v1 | Tab and Home banner commented out (`(player)/_layout.tsx`, `(player)/index.tsx`); referees still see an assigned cup fixture |
| Memberships: join or renew a turf's plan | `memberships` | ✅ | |
| Wallet: points balance (৳1 each), pay with points | `wallet` | ✅ checked on hosted | |
| Earn points: playing, kick-off seats, weekly streaks, referrals, MVP; earned points expire after 12 months | `wallet` | ✅ in `test:db`; not on hosted yet | Needs migration 019 on hosted. Amounts are defaults until the client sets them ([CHECKPOINT-REWRITE.md](CHECKPOINT-REWRITE.md) phase 4) |
| Top up by Bangla QR, SSLCommerz or bKash | `wallet`, `scan`, `payments/return` | ✅ checked on hosted in test mode | SSLCommerz's real sandbox opens a checkout and refuses forged confirmations; a real payment, bKash's sandbox and a Bangla QR acquirer are still to come |
| Pay a turf's desk QR | `scan` | ✅ | From points or through SSLCommerz |
| Drinks: the turf shop, buy at the turf | `shop/[turfId]` | ✅ checked on hosted | |
| Drinks machine: buy, pay by Bangla QR or points, the drop | `vend/[machineId]`, `m/[machineId]` | ✅ checked on hosted | Over the internet or carried by the phone over Bluetooth (development build). A jam refunds once; a late payment is kept as points; a fault stops sales; a paid drink that never drops comes back as points after 30 minutes (`refunds` job) |

## Turf owners

| Feature | Screens | Live |
| --- | --- | --- |
| List or claim a turf; set the turf's and plans' prices | `owner/index`, `owner/account` | ✅ checked on hosted |
| Bookings: mark paid, assign a referee, mark arrivals | `owner/index` | ✅ checked on hosted |
| Members: walk-ins, paid in the app (cashless: cash is refused, migration 022) | `owner/members`, `member/[id]` | ✅ checked on hosted |
| Referees: add and remove by phone number | `owner/account` | ✅ checked on hosted |
| Statements: who paid what, by week or month | `owner/statements` | ✅ |
| Shared slots held via LineUp: progress, deadline, decline as an exception; LineUp payouts | `owner/index`, `owner/statements` | ✅ in `test:db`; not on hosted yet |
| Shop: order status, stock | `owner/account` | ✅ checked on hosted |
| Pair a drinks machine with the code on its screen | `owner/account` | ✅ checked on hosted |

## Referees

| Feature | Screens | Live |
| --- | --- | --- |
| The match console: start, events, retry, restart, submit | `referee/index`, `match/[id]` | ✅ checked on hosted |
| Run a cup fixture; be assigned to one | `fixture/[id]` | ✅ |
| Profile | `referee/profile` | ✅ |

## Live updates (realtime)

Messages, lobbies and their players, connections, bookings and their players, games and confirmations, fixtures, payments, shop orders, stock, machines, KYC and team requests. Realtime only carries the signal; what changed is fetched through the API (ADR #8).

The demo also simulates a live city (match minutes ticking, slots filling on the home screen). Live mode has no such ticker: game changes arrive from the `games` table.

## On the phone only, by design

Theme, reduced motion, which wallet app you prefer, toasts and your current location.

## The server's own work (`/api/jobs`, Day 7)

A scheduler calls these with `CRON_SECRET`. Each run is recorded (`GET /api/jobs`, or `npm run jobs -- --status`). Setup: [backend/AGENTS.md](../backend/AGENTS.md#scheduled-jobs).

| Job | Every | What it does |
| --- | --- | --- |
| `tick` | 5 min | A QR nobody paid within 3 minutes goes back on sale at every machine, including machines that stopped polling. Results nobody disputed within a day count. Shared slots: a hold whose booker didn't pay in 15 minutes, or that didn't fill by its deadline, goes back on sale with every share refunded; unpaid seats and unanswered asks expire; at kick-off the money above the price comes back as points; payouts waiting on the owner's verification fall due once it's approved. When check-in closes, no-shows are judged and the players who turned up get their points. |
| `refunds` | 10 min | A paid drink that hasn't dropped 30 minutes after it was paid comes back as points. If the machine later reports the drop after all, the refund is taken back, once. Cash-back refunds for shares are sent to SSLCommerz or bKash once each, and followed up until the gateway says they're done. |
| `reconcile` | 10 min | SSLCommerz and bKash payments still pending 5 minutes after they started (up to 3 days) are asked about again, in case the IPN or the return never arrived. Only the gateway's "paid" settles one. |
| `payouts` | daily | Lists what LineUp owes turfs today and where to send it. Staff send each one and mark it sent. Earned points older than 12 months expire. |

## Not built yet

Solo play phases 4–6 (the Google map, teams, pools, Fill seats, push notifications), Google Calendar sync for turfs, the web app (`apps/web` is a scaffold), a Bangla QR acquirer's adapter, and a run of the firmware on real hardware.
