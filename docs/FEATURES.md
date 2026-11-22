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
| Meet players: ask to connect, accept, team requests | `meet`, `player/[id]` | ✅ checked on hosted | |
| Messages: direct and team chats, read receipts | `messages`, `chat/[id]` | ✅ checked on hosted | New messages arrive by realtime |
| Games: results, confirm a result, pick the best player, stats | `game/[id]`, `match/[id]` | ✅ checked on hosted | Undisputed results count after a day (`tick` job, and pg_cron) |
| Cups: register a team, fixtures | `cups`, `tournament/[id]`, `fixture/[id]` | ✅ | |
| Memberships: join or renew a turf's plan | `memberships` | ✅ | |
| Wallet: points balance (৳1 each), pay with points | `wallet` | ✅ checked on hosted | |
| Top up by Bangla QR, SSLCommerz or bKash | `wallet`, `scan`, `payments/return` | ✅ checked on hosted in test mode | SSLCommerz's real sandbox opens a checkout and refuses forged confirmations; a real payment, bKash's sandbox and a Bangla QR acquirer are still to come |
| Pay a turf's desk QR | `scan` | ✅ | From points or through SSLCommerz |
| Drinks: the turf shop, buy at the turf | `shop/[turfId]` | ✅ checked on hosted | |
| Drinks machine: buy, pay by Bangla QR or points, the drop | `vend/[machineId]`, `m/[machineId]` | ✅ checked on hosted | Over the internet or carried by the phone over Bluetooth (development build). A jam refunds once; a late payment is kept as points; a fault stops sales; a paid drink that never drops comes back as points after 30 minutes (`refunds` job) |

## Turf owners

| Feature | Screens | Live |
| --- | --- | --- |
| List or claim a turf; set the turf's and plans' prices | `owner/index`, `owner/account` | ✅ checked on hosted |
| Bookings: mark paid, assign a referee, mark arrivals | `owner/index` | ✅ checked on hosted |
| Members: walk-ins, cash payments | `owner/members`, `member/[id]` | ✅ checked on hosted |
| Referees: add and remove by phone number | `owner/account` | ✅ checked on hosted |
| Statements: who paid what, by week or month | `owner/statements` | ✅ |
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
| `tick` | 5 min | A QR nobody paid within 3 minutes goes back on sale at every machine, including machines that stopped polling. Results nobody disputed within a day count. |
| `refunds` | 10 min | A paid drink that hasn't dropped 30 minutes after it was paid comes back as points. If the machine later reports the drop after all, the refund is taken back, once. |
| `reconcile` | 10 min | SSLCommerz and bKash payments still pending 5 minutes after they started (up to 3 days) are asked about again, in case the IPN or the return never arrived. Only the gateway's "paid" settles one. |

## Not built yet

Google Calendar sync for turfs, the web app (`apps/web` is a scaffold), a Bangla QR acquirer's adapter, and a run of the firmware on real hardware.
