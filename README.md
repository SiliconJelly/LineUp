# LineUp

*Sip. Scan. Go.* Football at Dhaka's turfs: find a game, book a turf, play under a referee, build a player card from real matches, and buy drinks from the turf's machine with bKash or points.

A monorepo: an Expo (SDK 58) app for iOS, Android and web; a backend that is an Express API server in front of Supabase; and ESP32-S3 firmware for the drinks machine.

## Run it

Isolated installs — each project has its own `node_modules` (no root one):

```bash
npm run install:all     # install every project (leaves first)
cd apps/mobile && npx expo start
```

With no environment variables the app runs as an **offline demo** on seeded data: sign in with any number and any 6-digit code. Referee view: 01711 204455.

## Where we are

| Area | State |
| --- | --- |
| App (players, owners, referees) | Built, runs in the demo on iOS, Android and web |
| Database (`backend/supabase/migrations`) | 11 migrations; 222 security and money rules pass in PGlite (`npm run test:db`) |
| API server (`backend/src`) | Express, modular: auth, the read model (`world`), identity, turfs, matchmaking, games, shop, wallet, payments, drinks machines (`iot`) and scheduled jobs. All app data goes through it. Ready to deploy (Vercel or any Node host), not deployed yet |
| Live backend | Every app path runs end to end against the hosted Supabase project through the API (`npm run smoke:hosted`); not yet on a device build. What works, feature by feature: [docs/FEATURES.md](docs/FEATURES.md) |
| Payments | Three gateways: SSLCommerz checkout, bKash's own checkout, and Bangla QR (top-ups and drinks machines, settled by the acquirer's signed notification). Unit-tested against each gateway's documented answers; settle-once checked on hosted (`smoke:hosted`). Needs SSLCommerz and bKash credentials and a Bangla QR acquirer |
| Drinks machine | Protocol tested (`test:iot`, `test:firmware`); firmware not yet run on hardware |
| Store config | Bundle ids, icons, splash, permissions, iOS privacy manifest, EAS profiles done |

To launch: [docs/LAUNCH.md](docs/LAUNCH.md). To show turf owners the live backend: [docs/DEMO.md](docs/DEMO.md).

## Checks

```bash
npm run check
```

Typecheck, lint, database rules, API server, vend protocol and firmware protocol. CI runs the same and builds the firmware.

## Layout

```
apps/mobile/   the Expo app (screens, store, realtime, vend flow)
apps/web/      Next.js (scaffold only this week)
backend/       Express API server (backend/src) + Supabase (backend/supabase) + db tests
firmware/      ESP32-S3 drinks machine
docs/          architecture, roadmap, auth, conventions, handoff, launch, design, demo
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Design: [docs/DESIGN.md](docs/DESIGN.md). Contributor rules: [AGENTS.md](AGENTS.md).
