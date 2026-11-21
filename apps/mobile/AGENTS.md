# apps/mobile — agent guide

The Expo SDK 58 app (iOS + Android + web-preview). Scoped rules for this package; project-wide rules are in the root [AGENTS.md](../../AGENTS.md) and [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md).

> The app's code moves here from the repo root on Day 1 ([docs/MONOREPO.md](../../docs/MONOREPO.md)). Until then these rules apply to the app at the root.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in this package's `package.json` (pinned to SDK 58).
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v58.0.0/`.
3. For anything else, fetch https://docs.expo.dev/llms.txt and follow its links to the specific page. Never answer from memory.

## Commands (run from this package — `cd apps/mobile`; it has its own `node_modules`)

```bash
npm install                 # this app's deps only (isolated; no root node_modules)
npx expo install <package>  # ALWAYS use to add deps — resolves SDK-compatible versions
npx expo start              # dev server (also serves the api/ routes)
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency/config issues
```

Run lint and typecheck before declaring a task done.

## Navigation & routing

- **Expo Router** for all navigation. Routes live in `src/app/` — every file is a screen, `_layout.tsx` defines navigators. No `+api.ts` server routes: server code lives in `backend/src`, reached at `EXPO_PUBLIC_API_BASE`. Keep non-route code (components, hooks, store) out of `src/app/`.
- Import `Link`, `router`, `useLocalSearchParams` from `expo-router`.
- The app is role-gated in `src/app/_layout.tsx` with `Stack.Protected` (signed-in / onboarded / role). A new screen must be registered under the right guard.

## This app's rules

- **Data access goes through the backend API** (frontend → backend API → database). Screens call store actions; the live-mode overrides reach the backend. In live mode every read and write calls `api()` (`src/backend/api.ts`): `load.ts` is one `GET /api/world`, and `sync.ts` and `realtime.publish()` call the module routes. supabase-js stays for the sign-in session and the realtime subscription only; never use it to read or write data. Implement every action in **both** demo and live modes.
- **This app owns its types and tokens.** Domain types live in `src/data/` (`types.ts` → `domain.ts`); Floodlit tokens in `src/theme/` (`floodlit.ts` + `tokens.ts`). No shared `packages/` folder anymore.
- **Platform splits** via `*.native.ts` / `*.ts` / `*.web.ts` siblings behind a shared interface (see `src/iot/ble`, `src/iot/notify`). Don't branch on `Platform.OS` inside logic.
- **Design & copy:** Floodlit rules in [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md) — one volt action, "turf" not "pitch", status-as-words, points labelled, reduced-motion honoured.
- **Social auth + BLE need a development build**, not Expo Go (native modules): `eas build --profile development`.

## EAS

Build/sign/submit in the cloud: `npx eas-cli@latest build|submit`, OTA via `eas update`. No local Xcode/Android Studio.

- **Never create or edit `ios/` or `android/`** — they're generated (Continuous Native Generation). Configure native behaviour in `app.json` and config plugins (`plugins/with-wallet-apps.js`).
- After adding a library with native code, rebuild a development build.
- Prefer recommended Expo modules over third-party libraries.
