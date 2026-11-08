# Turfy

Dhaka plays its football at night. Rooftop cages in Dhanmondi, five-a-side pitches in Gulshan, a turf wedged between two buildings in Mirpur, all lit up until 1am. Getting a game together still means a WhatsApp group with 47 unread messages, someone paying the desk in cash, a cousin with a whistle as referee, and nobody remembering who scored.

Turfy turns that night into a product. Not "booking software for turfs", but **communal sport as an experience you walk into**: open the app, see which pitches are lit and who needs a player, fill the last spot, check in at the gate, rent boots, grab a cold can from the vending machine, play under a real referee, and watch your player card go up when the result's confirmed. The turf is the stadium; Turfy is matchday.

One app, three people in it:

- **Players** find games, build a card from real matches, pay with points, and play cups for prize money.
- **Turf owners** verify once, then run bookings, referees, rentals, drinks and payouts from their phone.
- **Referees** get a console that logs the match live and pays them per game.

It's one Expo codebase that ships to iOS, Android and the web, plus the server routes that talk to the payment gateway.

## Try it in a minute

```bash
npm install
```

```bash
npx expo start
```

Press `i` or `a` for a simulator, `w` for the browser, or scan the QR with a development build.

With no environment variables it runs as an **offline demo**: a seeded Dhaka with turfs, players, live games and cups, and a simulated city that keeps things moving (games fill up, slots free, goals go in). Some things to try:

- Sign in with any number and any 6-digit code.
- Pick **I play** to get a player card, or **I run a turf** to see the owner side and the verification flow.
- Sign in as **01711 204455** to land in the referee console. Referees don't sign up; a turf adds their number.
- Tilt your phone. The light behind every screen moves with you.

To run it live, copy `.env.example` to `.env.local` and fill in the Supabase URL and publishable key (see [Backend](#backend-supabase)).

## How it's built

### The big picture

```
┌──────────────────────────── src/ (one codebase) ─────────────────────────────┐
│                                                                              │
│   Screens  ─ src/app, Expo Router. Every file is a route; role shells are    │
│      │       guarded stacks (signed out → welcome → onboarding → your app).  │
│      │ read with selectors, call actions                                     │
│      ▼                                                                       │
│   Store  ─── src/store/useTurfy.ts. One Zustand store, saved on the phone.   │
│      │       The screens never know whether there's a server.                │
│      │ actions wrapped at startup (live builds only)                         │
│      ▼                                                                       │
│   Sync  ──── src/backend. Optimistic: the screen changes now, the server     │
│      │       confirms. If it says no, the change is rolled back and the      │
│      │       reason shows as a toast.                                        │
│      │                                         ▲                             │
│      │                                         │ live events                 │
│      │                              Realtime ── src/realtime. One interface, │
│      │                                          two engines: a simulated     │
│      │                                          city or Supabase Realtime.   │
└──────┼─────────────────────────────────────────┼─────────────────────────────┘
       │ supabase-js (row level security, RPCs)  │ postgres_changes
       ▼                                         │
┌──────────────────────────────────────────┐     │     ┌────────────────────────────┐
│ Supabase                                 │─────┘     │ API routes  src/app/api    │
│ Postgres + RLS, phone auth, Realtime,    │◄──────────│ EPS checkout, verify, IPN  │
│ private storage for ID photos            │  settles  │ (secrets live only here)   │
└──────────────────────────────────────────┘  payments └────────────────────────────┘
```

### Ideas worth knowing before you touch anything

**The store is the app.** Every screen reads from one Zustand store (`useTurfy`) and calls its actions: `bookSlot`, `joinLobby`, `buyAtTurf`, `applyMatchEvent` and so on. In the demo those actions are the whole story. In a live build, `installBackend()` in `src/backend/sync.ts` wraps each action once at startup so it also runs on the server. That's why there's no `if (backend)` anywhere in screen code. New feature? Add the action to the store first, make it work offline, then teach `sync.ts` how to send it.

**Two modes, one switch.** `backendEnabled` in `src/backend/client.ts` is true when `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set. Off means seeded data plus the mock city (`src/realtime/mock.ts`). On means Supabase, and the store starts empty so no demo data can leak into a real account.

**Realtime is an interface.** `src/realtime/client.ts` defines every live event: the match clock and goals, games filling, slots booked and freed, check-ins, chat, member payments. `mock.ts` fakes a busy Thursday night; `supabase.ts` turns database changes into the same events. `src/realtime/index.ts` picks one.

**Money only moves on the server.** The app never sends a price. Database functions (`book_slot`, `pay_with_wallet`, `buy_at_turf`, `start_payment`, `settle_payment`) look up the price, take advisory locks so two taps can't double-spend, and write to a ledger. Points are a ledger too: 1 point = ৳1, bought by Bangla QR, spent at the turf. EPS credentials and the Supabase secret key live only in the API routes and `src/server/`.

**Roles are separate apps behind guards.** `src/app/_layout.tsx` uses `Stack.Protected`: signed out sees `welcome`, signed in but new sees `onboarding`, then you get the player tabs, owner tabs or referee tabs. When a guard flips, a small `StageRedirect` steers you home so the browser's history can't strand you on an old screen.

**Theming without re-rendering everything.** `color.ink` is a Proxy that reads the active palette, and `themed(() => StyleSheet.create(...))` builds each style sheet once per theme on first use. Switching Day and Night swaps the scheme and remounts the screen tree. Components just say `color.accent` and never think about it.

**The 3D light.** `src/theme/tilt.tsx` keeps two shared values, how far the phone leans on x and y, on the UI thread. On iOS and Android, `tiltFeed.native.tsx` reads the gravity sensor and measures lean against a slowly tracked resting angle, so it works lying in bed or standing at the pitch. On the web, `tiltFeed.tsx` follows the pointer or `deviceorientation`. `Backdrop` moves four soft lights at different depths and `Float` slides objects the other way. Off when the phone asks for reduced motion, or with **Moving light** in Settings.

**Drawn, not downloaded.** The ball, coins, boots, cans, shields, the Dhaka map, the pitch heatmaps and the player cards are all SVG, drawn in code (`art.tsx`, `map.tsx`, `src/data/dhaka.ts`, `card.tsx`). Everything stays sharp on every screen, follows the theme, adds almost nothing to the bundle, and the map works offline without an API key.

### The stack, and why it's cross-platform

| Layer | What we use | Why it's here |
| --- | --- | --- |
| Runtime | **Expo SDK 58**, React Native 0.88 (New Architecture), React 19.3 | One codebase for iOS, Android and web. `ios/` and `android/` are generated (Continuous Native Generation), so native config lives in `app.json` and config plugins |
| Compiler | **React Compiler** (`experiments.reactCompiler`) | Memoisation for free; keep components pure and the linter happy |
| Navigation | **Expo Router 58** with typed routes | File-based routes, deep links (`turfy://`), role guards with `Stack.Protected`, and **API routes** in the same project (`web.output: "server"`) |
| Motion | **Reanimated 4** + Worklets | Springs, layout transitions between onboarding steps, and the tilt backdrop all run on the UI thread at 60fps |
| Graphics | `react-native-svg`, `expo-linear-gradient` | Art, map, cards, gradient tiles. Same pixels on every platform |
| State | **Zustand 5** with `persist` on AsyncStorage | One store, saved on the device, so the demo and your settings survive a restart |
| Backend | **Supabase** (`@supabase/supabase-js`) | Postgres with row level security on every table, phone OTP auth, Realtime, private Storage. Sign-in is kept in SQLite-backed `localStorage` on phones (`expo-sqlite`) and `window.localStorage` on the web |
| Payments | EPS gateway via API routes, Bangla QR (EMVCo) | bKash, Nagad, Rocket, cards and every bank app through one QR standard |
| Device | `expo-camera`, `expo-location`, `expo-image-picker`, `expo-haptics`, `expo-keep-awake` | Scan to pay, games near you and check-in, owner ID photos, taps that feel physical, a referee screen that never sleeps |
| Sharing | `react-native-view-shot` + `expo-sharing`, `html2canvas-pro` on web, `react-native-qrcode-svg`, `expo-print` | Share your player card at 4:5, show a pickup code, download a statement PDF |
| Type | Big Shoulders Display, Anek Bangla | Scoreboard numbers, and one family for both Latin and Bangla text |
| DB tests | **PGlite** | Runs every migration and 118 security and money rules in Node, no Docker |
| Ship | **EAS** Build, Submit, Update, Hosting | Cloud builds and store submissions, over-the-air fixes, and hosting for the API routes |

Where the platforms differ, the code splits by file extension (`.native.tsx`, `.web.ts`) or a `Platform.OS` check, and the rest is shared:

| | iOS and Android | Web |
| --- | --- | --- |
| Tilt | Gravity sensor | Pointer, or `deviceorientation` on phones |
| Sign-in storage | `expo-sqlite` localStorage | Browser localStorage |
| Share card | View snapshot to the share sheet | Canvas render, then Web Share or download |
| Owner ID photos | Camera | File picker |
| Payment checkout | In-app browser, back through a deep link | Pop-up that hands the result back through `/payments/return` |

## A night on Turfy

### Signing in

One question per screen, each sliding in from the side: a short intro, your number (Bangladesh flag, spaces itself as you type, a tick box for the terms and privacy policy), then a 6-box code that fills from the SMS, checks itself on the last digit, shakes when it's wrong and offers a resend after 30 seconds. Live builds use Supabase phone auth; the demo takes any code.

Then you pick who you are:

- **I play**: your name, then kit colour, position and area, with your card updating as you choose.
- **I run a turf**: your name as on your ID, pick your listed turf or add one (address, area, price, formats, a pin from your location), photos of both sides of your NID and a selfie holding it, then the bKash, Nagad, Rocket or bank account for payouts. You land on your dashboard with a "Verifying your turf" banner. Players can't see or book a new turf until Turfy approves it.
- **Referees** never see this screen. When a number a turf added signs in, Turfy says which turfs added it, asks for a name, and opens the console.

### Players

| Tab | What's there |
| --- | --- |
| Home | Your card, points, tiles for Find me a game, Book a pitch, Scan and pay and Buy points, a **You're at …** card with Rent gear and Drinks when you're at a turf, your next game as a scoreboard, games near you, the biggest cup |
| Cups | Tournaments with prize money: pool, places left, entry fee, live tables and fixtures, official rules |
| Play (the ball) | The live map: price and next-free-hour pins, a red pulse where a match is on right now, green where a game needs players, and a swipeable strip of turf cards. Search, Find me a game, teams and players near you |
| Points | Your balance, buy more with a Bangla QR you pay from any bank or wallet app, scan a desk QR, memberships, your pass, activity |
| Me | Your player card, share it, stats, achievements, recent games, settings |

**The player card** (`src/data/rating.ts`) is built from real data: goals, assists and clean sheets per game, peer ratings, reliability, endorsements. Six attributes, an overall rating, Bronze, Silver or Gold, and **Floodlit** when you've won four of your last five. Share renders a 4:5 image, the shape Instagram and Facebook feeds show in full.

**At the turf.** Check in to a game, or be within 250 m of a turf, and home offers **Rent gear** (boots, kit, ball, keeper gloves, bibs) and **Drinks** from the turf's vending machine. Pay with points, get a 4-digit code and QR, show it at the desk or tap **Dispense** at the machine. No cash anywhere.

### Turf owners

**This week** is one earnings card (the total, the change on last week, a bar per night, where it's paid out), then matches, unpaid bookings, rental and drink sales, and tonight. **Statements** breaks down every taka by night and team and exports a PDF. **Turf** has verification, prices, **Referee phones** (add a number, send the invite, see who's active), rental and drink stock with tonight's orders, members, the desk QR, and settings.

### Referees

A monthly earnings card, then tonight's matches. The console logs goals (open play, penalty, own goal), fouls with restarts and cards (a second yellow becomes a red), subs and saves, and the screen stays awake. The referee submits the result, both captains confirm or dispute it, and only then do stats, cup tables and the Golden Boot count it. Undisputed results count after 24 hours.

## Backend (Supabase)

`supabase/migrations/` is the whole database: tables, row level security on every table, column grants that hide phone numbers and NID numbers, and functions for everything that moves money or settles a result. Stats, cup tables and the Golden Boot are views over confirmed games, so nobody can edit their way up the table.

| Migration | What it adds |
| --- | --- |
| `…01_schema` | Profiles, turfs and staff, teams, referees, bookings, open games, cups and fixtures, games and events, chat, plans, memberships, payments, the wallet ledger |
| `…02_security` | Row level security, column grants, who can see whose phone |
| `…03_functions` | `book_slot`, `assign_referee`, `submit_result`, `confirm_result`, `resolve_dispute`, `start_payment`, `settle_payment`, `pay_with_wallet`, `join_lobby`, `block_user`, `delete_my_account` and friends |
| `…04_stats_realtime` | Views for career stats, cup tables, the Golden Boot, team records and balances, plus the Realtime publication |
| `…05_points_shop_kyc` | Terms consent, owner verification (`owner_kyc`, `submit_kyc`, server-only `review_kyc`, a private `kyc` bucket), referee invites, and the turf shop (`turf_items`, `shop_orders`, `buy_at_turf`, `mark_order`) |

To set it up:

1. Create a project (`npx eas-cli@latest integrations:supabase:connect` or the dashboard).
2. Push the migrations with `npx supabase db push`.
3. Turn on phone auth with an SMS provider that reaches Bangladeshi numbers.
4. Set `SUPABASE_SECRET_KEY` on the API server only.

`npm run seed:sql` regenerates `supabase/seed.sql` from the demo data in `src/data/seed.ts`. Owners claim a listed turf by signing in with the number in `turfs.contact_phone`. Until there's an admin screen, approve a new owner from the SQL editor with `select public.review_kyc('<id>', true);`.

`npm run test:db` spins up Postgres in PGlite, applies every migration and the seed, and checks 118 rules as each kind of user: strangers can't read phone numbers, nobody can write points into the ledger, the server sets every price, and nobody can buy a drink from across town.

## Payments: EPS and Bangla QR

Everything goes through [EPS](https://eps.com.bd/sports-and-fitness-payment-solutions): bKash, Nagad, Rocket, Visa, Mastercard, Amex, internet banking and Bangla QR. One pay sheet (`src/components/pay.tsx`) handles points top-ups, memberships, cup entry and desk payments.

1. The app calls `POST /api/payments/eps/initiate` with what it's paying for, never a price.
2. The server prices it with `start_payment`, signs in to EPS and gets a hosted checkout page.
3. The app opens it in an in-app browser; EPS sends the player back through `/api/payments/eps/return`.
4. `/api/payments/eps/verify`, or EPS's notification at `/ipn`, asks EPS for the real status and records it with `settle_payment`, checking the amount.

`src/server/eps.ts` matches EPS's official Node SDK (HMAC-SHA512 `x-hash`, token caching, sandbox and live URLs). With no EPS credentials, development shows a clearly labelled test checkout where no money moves; a production server without credentials refuses to take payments.

**Points by Bangla QR.** Buy points shows a dynamic Bangla QR for the exact amount with the payment's reference inside (`src/payments/banglaqr.ts` encodes the EMVCo format, CRC included). Pay it from any bank or wallet app: save it and scan from your photos, or scan from a friend's phone. The app watches the payment and the points land when it settles.

| Variable | Where | What |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | App | Public by design; row level security does the protecting |
| `EXPO_PUBLIC_API_BASE` | App | Where the API routes live, if not the dev server |
| `EXPO_PUBLIC_BANGLA_QR_NETWORK` | App | The network id EPS assigns (it's printed on every QR anyway) |
| `SUPABASE_SECRET_KEY` | Server only | Records payments EPS has confirmed |
| `EPS_USERNAME`, `EPS_PASSWORD`, `EPS_HASH_KEY`, `EPS_MERCHANT_ID`, `EPS_STORE_ID` | Server only | Your EPS merchant account |
| `EPS_SANDBOX` | Server only | `false` for real money |
| `PUBLIC_URL` | Server only | The API's public URL, for EPS's return and notification links |

Never put a server-only value behind `EXPO_PUBLIC_`: anything with that prefix is baked into the app bundle.

## Shipping

- **API:** `npx expo export --platform web`, then `npx eas-cli@latest deploy`. Set `"origin"` on the `expo-router` plugin to that URL so the phone apps can reach it.
- **Builds:** `npx eas-cli@latest build --profile preview` for an internal APK or ad-hoc build, `--profile production` for the stores, then `npx eas-cli@latest submit` (fill in `ascAppId` in `eas.json` first). Bundle id `com.siliconjelly.turfy` on both stores.
- **Updates:** JavaScript-only fixes can go out with `npx eas-cli@latest update`. Adding a library with native code needs a new build.
- **Icons and splash:** `python3 scripts/make-icons.py` draws the icon, Android adaptive and monochrome layers, Day and Night splash and favicon from the same ball geometry as the in-app mark.
- **Store review:** account deletion is in Me, Settings. Cups show their rules and say Apple and Google aren't sponsors (guideline 5.3). Bookings, rentals and cup entries are real-world services, so they're paid through EPS, not in-app purchase (3.1.3(e)). `/privacy` and `/terms` are public pages; put your real contact in `src/data/legal.ts`. Report and block are on every profile and chat (1.2). The iOS privacy manifest is in `app.json`.

## Repo map

```
src/
  app/                       every file is a screen (Expo Router)
    _layout.tsx              fonts, theme, tilt, role guards
    welcome, onboarding      sign-in and setup, one step per screen
    (player)/                Home, Cups, Play, Points, Me
    owner/                   This week, Statements, Turf, Members
    referee/                 Matches, Me
    shop/[turfId]            rentals and drinks at the turf
    game/, fixture/, match/  check-in, sides, the referee console, match centre
    find, host, lobby/       matchmaking and open games
    scan, pass, memberships  paying and passes
    tournament/[id]          prize pool, registration, table, rules
    api/payments/eps/        initiate, return, verify, ipn (server only)
  components/                ui kit, tile, art, backdrop, hero, otp, topup, earnings, card, map, nearby, pay, cups
  data/                      types, seed, game clock and stats, rating, nearby, Dhaka map, business, legal
  store/useTurfy.ts          the Zustand store
  backend/                   Supabase client, loading, sync, id mapping
  realtime/                  live event interface, mock city, Supabase engine
  payments/                  checkout client, Bangla QR, public config
  server/                    EPS and Supabase admin clients (server only)
  hooks/                     where you are, whether you're at a turf, the clock, reduced motion
  theme/                     tokens (Day and Night), scheme switching, tilt
supabase/                    migrations, seed, PGlite tests
scripts/                     icon drawing, seed SQL generation
```

## House rules

- Add packages with `npx expo install <name>`, not `npm install`, so versions match the SDK.
- Before you push: `npm run typecheck`, `npm run lint`, and `npm run test:db` if you touched `supabase/`.
- Don't create or edit `ios/` or `android/`; configure native things in `app.json`.
- Change demo data in `src/data/seed.ts`, then run `npm run seed:sql`.
- Use the tokens in `src/theme/tokens.ts`, not raw colours. Tiles take a `vivid` tone; text on them is white except on `sun`.
- Read [AGENTS.md](AGENTS.md) (Expo changes fast, so check the versioned docs) and [DESIGN.md](DESIGN.md) (why it looks the way it does).

## Not built yet

- The live layer is type-checked and its database rules are tested, but it hasn't run end to end against a real Supabase project. Do that before submitting.
- Bangla QR top-ups need your acquiring bank's notification to call `settle_payment`.
- Vending machines need to read paid orders (`shop_orders` over Realtime) to drop drinks. Today the player's **Dispense** tap marks the order done.
- An admin screen for Turfy's verification team (`review_kyc` from the SQL editor for now).
- An SMS provider for Bangladeshi numbers, and EPS merchant credentials.
- In-app screens to create teams, cups and fixtures, approve turf claims and settle disputes. The database functions exist; use the dashboard for now.
- Push notifications, crash reporting, and photos on player cards.
