# Turfy

Football for Dhaka's turf scene. Find a game near you, build a player card from real matches and share it, join turf memberships, pay with bKash, Nagad, cards or Bangla QR, and play cups for prize money. Turf owners run bookings, members and payments from the same app.

Built with Expo (SDK 58) and Expo Router. One codebase runs on iOS, Android and the web, and the same project hosts the small server API that talks to the payment gateway.

## Run it

```bash
npm install
npx expo start
```

Scan the QR code with Expo Go, press `i` / `a` for a simulator, or `w` for the browser.

## Sign in

Phone number and a 6-digit code, no password. New users choose **I play** (name, area, position, free nights and a kit colour) or **I run a turf** (which turf). In this build no SMS is sent and any 6 digits work; connect a phone OTP provider (for example Supabase Auth with an SMS gateway) before launch.

## For players

| Tab | What's there |
| --- | --- |
| Home | Your mini card and rating lit in your kit colour, form, wallet balance, quick actions (Find game, Book, Scan & pay, Top up), your next game as a scoreboard, games near you, and the biggest cup |
| Cups | Tournaments with prize money: prize pool, places left, entry fee, register and pay, live tables and fixtures, official rules |
| Play (centre ball) | The live map of turfs near you, search, Find me a game, and lists of games with space, empty pitches, teams and players |
| Wallet | Balance, top up through EPS, scan a turf's Bangla QR to pay, memberships as cards, your pass, and activity |
| Me | Your player card, share it, stats, achievements, recent games and settings (kit colour, shirt number, sign out, delete account) |

### The player card

`src/data/rating.ts` turns real data into a card: an overall rating and six attributes (pace, shooting, passing, dribbling, defending, physical; keepers get diving, handling, kicking, reflexes, speed and positioning). Inputs are goals, assists and clean sheets per game, peer ratings, reliability and what teammates endorse you for. Tiers are Bronze, Silver and Gold by rating, and Floodlit when you've won four of your last five. The shirt on the card is your kit colour and number.

**Share card** renders a 4:5 image (the shape Instagram and Facebook feeds show in full) with `react-native-view-shot` and opens the share sheet with `expo-sharing`. On the web it uses the browser's share sheet or downloads the PNG.

### Finding a game, a team or players

Now under Play: the SVG map of Dhaka with live pins, search that understands positions, Find me a game for solo players, Start a game (holds an empty slot, invites nearby players, books itself when full), teams with space, and players near you. See `src/components/map.tsx` and `src/data/nearby.ts`.

## For turf owners

Today (tonight's schedule, open games filling, money in, members paid up), Members, Payments and Turf. The Turf tab has the turf's **desk Bangla QR** to print, and the payment gateway status.

## Payments: EPS and Bangla QR

Turfy pays through [EPS](https://eps.com.bd/sports-and-fitness-payment-solutions), which covers bKash, Nagad, Rocket, Visa, Mastercard, Amex, internet banking and Bangla QR. One pay sheet (`src/components/pay.tsx`) is used everywhere: wallet top-ups, memberships, cup entry fees and desk payments. You pay from your Turfy balance or through EPS.

**How a payment works**

1. The app calls `POST /api/payments/eps/initiate`, an Expo Router API route in `src/app/api/payments/eps/`.
2. The server signs in to EPS and starts the payment with `InitializeEPS`. EPS returns a hosted checkout page.
3. The app opens it in an in-app browser. EPS sends the player back through `/api/payments/eps/return` to the app's own link.
4. The app asks `GET /api/payments/eps/verify`, which checks `CheckMerchantTransactionStatus` with EPS. Only a confirmed payment counts.

The server code is `src/server/eps.ts`, written to match EPS's official Node SDK: HMAC-SHA512 `x-hash` headers, token caching, sandbox and live URLs. Secrets never reach the app.

**Configure it** in EAS environment variables or your host, never in `app.json`:

| Variable | What |
| --- | --- |
| `EPS_USERNAME`, `EPS_PASSWORD` | Your EPS merchant API login |
| `EPS_HASH_KEY` | The hash key EPS gives you |
| `EPS_MERCHANT_ID`, `EPS_STORE_ID` | Your merchant and store ids |
| `EPS_SANDBOX` | `false` for live payments; anything else uses the sandbox |
| `PUBLIC_URL` | Where the API is hosted, for EPS's return URLs |
| `EXPO_PUBLIC_BANGLA_QR_NETWORK` | The Bangla QR network id EPS assigns (public, printed on QR codes) |

Deploy the API with `npx expo export --platform web` and `eas deploy`, then set `"origin"` on the `expo-router` plugin in `app.json` to that URL so the iOS and Android apps can reach it.

**Test mode.** With no EPS credentials, the server answers `mode: demo` in development, and the pay sheet shows a clearly labelled test checkout where no money moves. A production server without credentials refuses payments instead, and a production app never falls back to test mode.

**Bangla QR** (`src/payments/banglaqr.ts`) encodes and reads the EMVCo merchant format Bangla QR is built on, including the CRC. Players scan a turf's desk code with the camera (`expo-camera`), confirm the amount and pay. Each turf's merchant account and the network id are placeholders until EPS onboards the turf.

**Before going live:** price orders on the server from their ids instead of trusting the amount the app sends, store payments in a database, handle EPS's IPN callback, and pay out prizes and refunds from the server.

## Shipping to the App Store and Google Play

- **Ids:** `com.siliconjelly.turfy` on both stores (`app.json`). Change it before the first build if you want another.
- **Icons and splash:** `python3 scripts/make-icons.py` draws the icon, Android adaptive layers, monochrome icon, splash image and favicon from the same ball geometry as the in-app mark.
- **Builds:** `eas.json` has `preview` (internal, APK on Android) and `production` (auto-incrementing build numbers). Run `npx eas-cli@latest build --profile production` and `npx eas-cli@latest submit`; fill in `ascAppId` first.
- **Permissions:** location (games near you, check-in) and camera (scan to pay), with plain-language reasons. Microphone is blocked.
- **Review notes:** account deletion is in Me, Settings. Cups show their official rules in the app and say Apple and Google aren't sponsors (App Store guideline 5.3). Bookings, memberships and cup entries are real-world services, so they're paid through EPS rather than in-app purchase (guideline 3.1.3(e)). Give reviewers a test number; any code works until real SMS is connected.
- **Encryption:** `usesNonExemptEncryption: false` (standard HTTPS only).

## Real-time

`src/realtime/client.ts` defines every live event: match clock and goals, open games filling and appearing, slots booked and freed, check-ins, chat and member payments. `src/realtime/mock.ts` simulates the backend for the demo. To go live, implement `RealtimeClient` against your backend (Supabase Realtime fits) and swap it in.

## Layout

```
src/
  app/
    (player)/                Home, Cups, Play, Wallet, Me
    owner/                   Today, Members, Payments, Turf
    api/payments/eps/        initiate, return and verify (server only)
    find, host, lobby/[id]   matchmaking and open games
    scan, pass, memberships  wallet flows
    tournament/[id]          prize pool, registration, table, rules
    booking/, game/          check-in, pick sides, referee mode
  components/                ui kit, brand (ball mark, launch), card, glow, pay, actions, cups, map, nearby
  data/                      types, seed, game clock and stats, rating (player card), nearby, dhaka map, business
  payments/                  checkout client, Bangla QR, public config
  server/eps.ts              EPS gateway client (server only)
  store/useTurfy.ts          Zustand store, saved on the device
  theme/tokens.ts            colour, kits, tiers, type, spacing, motion
```

## Design

See [DESIGN.md](DESIGN.md).

## Not built yet

- Real SMS sign-in and a backend database. Everything is seeded in `src/data/seed.ts` and saved on the phone.
- EPS merchant onboarding: the gateway code is ready but needs your credentials, and turfs need merchant accounts for their Bangla QR codes.
- New players start from the demo player's stats. On a real backend they'd start unrated and build up from their first refereed game.
- Player photos on cards. The shirt stands in for now.
- Push notifications. In the demo, live events show as in-app toasts.
- Owner editing of prices, slots and plans.
