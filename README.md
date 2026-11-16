# LineUp

*Sip. Scan. Go.* Football at Dhaka's turfs: find a game, book a turf, play under a referee, build a player card from real matches, and buy drinks from the turf's machine with bKash or points.

One Expo (SDK 58) codebase for iOS, Android and web, a Supabase backend, server routes for payments and machines, and ESP32-S3 firmware for the drinks machine.

## Run it

```bash
npm install
npx expo start
```

With no environment variables it runs as an **offline demo** on seeded data: sign in with any number and any 6-digit code. Referee view: 01711 204455.

## Where we are

| Area | State |
| --- | --- |
| App (players, owners, referees) | Built, runs in the demo on iOS, Android and web |
| Database (`supabase/migrations`) | 7 migrations; 154 security and money rules pass in PGlite (`npm run test:db`) |
| Live backend | Wired and type-checked, **not yet run end to end against a hosted Supabase project** |
| Payments | EPS and Bangla QR code written; needs EPS merchant credentials and the acquirer's notification |
| Drinks machine | Protocol tested (`test:iot`, `test:firmware`); firmware not yet run on hardware |
| Store config | Bundle ids, icons, splash, permissions, iOS privacy manifest, EAS profiles done |

To launch: [docs/LAUNCH.md](docs/LAUNCH.md). To show turf owners the live backend: [docs/DEMO.md](docs/DEMO.md).

## Checks

```bash
npm run check
```

Typecheck, lint, database rules, vend protocol and firmware protocol. CI runs the same and builds the firmware.

## Layout

```
src/app/        screens (Expo Router) and API routes (api/payments, api/iot)
src/store/      the Zustand store; src/backend/ mirrors it to Supabase
src/iot/        vend protocol, Bluetooth, the vend flow
src/server/     EPS and machine signing (server only)
supabase/       migrations, seed, tests
firmware/       ESP32-S3 drinks machine
docs/           launch checklist, owner demo
```

Design: [DESIGN.md](DESIGN.md). Contributor rules: [AGENTS.md](AGENTS.md).
