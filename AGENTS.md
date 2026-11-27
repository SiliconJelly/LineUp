# AGENTS.md — LineUp

Football at Dhaka's turfs: find a game, book a turf, play under a referee, build a player card, buy drinks from the turf's machine. One product, three surfaces, **one Supabase backend**.

This is the umbrella guide for everyone and every agent working in the repo. Read the doc for what you're doing, then your package's `AGENTS.md`.

## The product & architecture

- **`apps/mobile`** — Expo SDK 58 app (iOS + Android + web-preview). The flagship. → [apps/mobile/AGENTS.md](apps/mobile/AGENTS.md)
- **`apps/web`** — Next.js, built last; scaffold only this week. → [apps/web/AGENTS.md](apps/web/AGENTS.md)
- **`backend`** — the backend, two layers in one folder: an **Express 5 API server** (`backend/src`, modular services) that apps + web call, in front of the **Supabase data layer** (`backend/supabase`: Postgres + RLS + Auth + Storage + Realtime). The server verifies the Supabase JWT and keeps authz/money in the tested SQL functions (`test:db`). Deployable anywhere (Vercel). → [backend/AGENTS.md](backend/AGENTS.md)
There is **no shared `packages/` folder** — each project is self-contained (frontend → backend API → database). The apps own their own types and design tokens; the backend owns data access.

Full system design, module map and scaling: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

> **Monorepo layout.** The app lives at `apps/mobile`, the web scaffold at `apps/web`, the backend (Express + Supabase) at `backend/`, firmware at `firmware/`. Dependencies are **isolated per project** (no npm workspaces, no Turborepo, no root `node_modules`, no shared packages) — see [docs/MONOREPO.md](docs/MONOREPO.md).

## Start here

| If you're… | Read |
| --- | --- |
| Getting oriented | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Checking what works today | [docs/FEATURES.md](docs/FEATURES.md) |
| Deploying the API server | [backend/AGENTS.md](backend/AGENTS.md#deploying-the-api) |
| **Taking v1 to the stores (current work)** | **[docs/V1-LAUNCH.md](docs/V1-LAUNCH.md)** — 4 gated phases, API hookup, production tests |
| Planning the week | [docs/ROADMAP.md](docs/ROADMAP.md) — 7 days, auth-first, app+backend first, web last |
| Building auth (step one) | [docs/AUTH.md](docs/AUTH.md) |
| Writing any code | [docs/CONVENTIONS.md](docs/CONVENTIONS.md) |
| Picking up / handing off work | [docs/HANDOFF.md](docs/HANDOFF.md) |
| Doing the monorepo move | [docs/MONOREPO.md](docs/MONOREPO.md) |
| Working on a backend module | [backend/MODULES.md](backend/MODULES.md) |

## Non-negotiables (project-wide)

1. **Frontend → backend API → database.** The apps reach data only through the backend's HTTP APIs; only the backend (`backend/src`) touches Supabase/the database. A frontend importing `@supabase/supabase-js` to read app data is a bug. The mobile app keeps supabase-js only for its sign-in session and the realtime subscription (signals only; ADR #8 in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).
2. **Every data action works in both demo and live modes** (the two-mode contract — [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).
3. **Authorization & money rules live in SQL** (RLS + `security definer` functions), covered by `npm run test:db`. The backend delegates to them; never re-derive them in JS or gate them only in a client.
4. **Respect module boundaries** — the backend's business logic lives in `backend/src/modules/<name>/*.service.ts`.
5. **Keep `npm run check` green** — typecheck, lint, test:db, test:iot, test:firmware. Don't merge red.
6. **Follow the Floodlit design & copy rules** — one volt action per screen, "turf" not "pitch", status-as-words, points labelled, reduced-motion honoured ([docs/DESIGN.md](docs/DESIGN.md), [docs/CONVENTIONS.md](docs/CONVENTIONS.md)).

## Mobile / Expo rules (apply now, at the repo root)

Expo ships breaking changes every SDK release — **do not trust training data.** Before writing any Expo, EAS, or React Native code:

1. Read the major version of `expo` in `package.json` (SDK 58).
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v58.0.0/`.
3. For anything else, fetch https://docs.expo.dev/llms.txt and follow its links. Never answer from memory.

- **`npx expo install <package>`** to add deps (resolves SDK-compatible versions) — never `npm/yarn/pnpm add`. This repo uses **npm**, with **isolated installs**: each project has its own `node_modules`/`package-lock.json`, there is no root `node_modules`, and local packages are linked with `file:` deps (`npm run install:all` to install everything; `cd <project> && npm install` for one — never `--prefix` from root). See [docs/MONOREPO.md](docs/MONOREPO.md).
- **Expo Router** for navigation; routes live in `src/app/`; the app is role-gated in `_layout.tsx`. Server code lives in `backend/src`, not in Expo Router `+api.ts` routes.
- **Never create or edit `ios/`/`android/`** — generated (CNG). Configure native behaviour in `app.json` and config plugins.
- Native-code libraries (BLE, social sign-in) need a **development build**, not Expo Go.
- Build/sign/submit via EAS: `npx eas-cli@latest build|submit`, OTA via `eas update`.

Full mobile guide: [apps/mobile/AGENTS.md](apps/mobile/AGENTS.md).

## Commands

```bash
npm run check   # typecheck + lint + test:db + test:iot + test:firmware (what CI runs)
```

Per-surface commands are in each package's `AGENTS.md`.

**Git workflow:** integration branch is **`development`**; cut `dayN-<slug>` / `feat/<module>-<slug>` branches from it and merge back when `npm run check` is green. Commits are authored by **`habib-153`** with **no `Co-Authored-By` trailers**. `master` stays releasable. Full rules: [docs/HANDOFF.md](docs/HANDOFF.md).
