# Monorepo migration (Day 1)

How today's single-app repo becomes the multi-package layout in [ARCHITECTURE.md](ARCHITECTURE.md#repository-shape-target) without breaking the demo or the test suites. Do this as **one PR**, land it green, then everyone branches off it. Nobody should start module work until this is merged — it moves every path.

> **Dependencies: isolated installs, no workspaces, no shared packages (updated).** The repo does **not** use npm workspaces or Turborepo, and there is **no shared `packages/` folder**. Each project (`apps/mobile`, `apps/web`, `backend`) is a **standalone npm package with its own `node_modules` and `package-lock.json`** — there is no root `node_modules`, and no cross-project `file:` links. Projects talk over the backend's HTTP API (frontend → backend API → database). *(The historical steps below describe the original Turborepo + shared-packages layout, since superseded — see ARCHITECTURE ADR #5/#7.)*
>
> - **Install everything:** `npm run install:all` (runs `npm install` in each project, leaves first). CI uses `npm run install:all -- ci`.
> - **Install one project:** `cd <project> && npm install` — **never** `npm install --prefix <project>` from the root (npm then adds the root as a spurious `file:..` dep).
> - **Root scripts don't fan out through turbo** — they delegate with `npm run <script> --prefix <project>` (see root `package.json`). `npm run check` still runs typecheck + lint + `test:db` + `test:iot` + `test:firmware`.

## Target

```
lineup/
├── apps/mobile/     ← everything that is the app today (src/, app.json, eas.json, assets/, plugins/)
├── apps/web/        ← Next.js shell (scaffold only this week)
├── backend/         ← today's supabase/ + the Node test scripts that drive it
│   ├── supabase/    ← migrations, functions, seed.sql, config.toml
│   └── tests/       ← database.test.mjs (+ PGlite harness)
├── packages/
│   ├── shared/      ← domain types + zod (extracted from src/data/types.ts)
│   ├── sdk/         ← typed data access over supabase-js (extracted from src/backend/*)
│   ├── theme/       ← design tokens (from src/theme/tokens.ts)
│   └── config/      ← shared eslint + tsconfig base
├── docs/            ← already here
├── scripts/         ← install-all.mjs (per-project installs, no root node_modules)
└── package.json     ← root scripts only; no deps, no workspaces (see note above)
```

## Order of operations

Keep the tree runnable at each step; commit between steps.

1. **Workspaces + Turbo.** Add root `package.json` with `"workspaces": ["apps/*","backend","packages/*"]` and `"packageManager": "npm@..."`; add `turbo.json` with `check`, `lint`, `typecheck`, `build` pipelines. Root scripts delegate to turbo.
2. **Move the app.** `git mv` the app into `apps/mobile/`: `src/`, `app.json`, `eas.json`, `assets/`, `plugins/`, `tsconfig.json`, `eslint.config.js`, `.expo/`. Give it its own `package.json` (name `@lineup/mobile`) holding today's Expo deps. Verify `apps/mobile` still runs in demo mode.
3. **Move the backend.** `git mv supabase/ backend/supabase/` and the DB test (`supabase/tests/` → `backend/tests/`). Backend `package.json` (name `@lineup/backend`) owns the `test:db`/`seed:sql` scripts and their dev deps (`@electric-sql/pglite`). Run Supabase CLI with `--workdir backend` (or `backend/supabase`). Keep migration filenames/numbers.
4. **Extract `packages/theme`.** Move `src/theme/tokens.ts` → `packages/theme`. Keep platform-neutral values (colours, type scale, spacing, radii); leave RN-specific helpers (`tilt`, `tiltFeed`, `scheme`) in the app, importing tokens from the package. App imports `@lineup/theme`.
5. **Extract `packages/shared`.** Move `src/data/types.ts` (and pure domain helpers like `money.ts`, `game.ts` logic) → `packages/shared`. Add zod schemas for trust-boundary data (payment/QR/edge input). App and backend mapping import `@lineup/shared`.
6. **Extract `packages/sdk`.** **The biggest step** — do it last and carefully; it's what both clients share. The live backend is **not** only `src/backend/` — it's three paths, and all must move behind the SDK (see [ARCHITECTURE.md](ARCHITECTURE.md#demo-mode-and-live-mode-the-two-mode-contract)):
   - `src/backend/{client,load,map,sync,ids}.ts` — action overrides + data loading (incl. `pushGame`, `refresh`).
   - `src/realtime/{client,supabase,index}.ts` — chat, check-in, lobby invites, game push. **Keep the `RealtimeClient` interface** so the demo mock stays swappable; **keep `RealtimeBridge`'s auto-push** of a referee's game.
   - `src/payments/*` and the client side of `src/app/api/**` — top-up / settlement / vend flows.
   Reorganize into module slices (`auth.ts`, `turfs.ts`, …). The demo-mode store and the mock realtime stay in the app and call nothing in the SDK. Verify demo mode still runs after this step.
7. **Scaffold `packages/config`.** Shared `tsconfig.base.json` + flat eslint config; each package extends them.
8. **Scaffold `apps/web`.** `create-next-app` shell that imports `@lineup/sdk` and `@lineup/theme` and renders one authed page — proves the shared layers are reusable. No features.
9. **CI.** Update `.github/workflows/ci.yml` to run `npm ci` at root then `npm run check` (turbo fans out). Keep the firmware job. Update paths (`firmware/` stays at root or moves under `apps/mobile` — keep at root; it's its own thing).

## Guardrails during the move

- **`npm run check` must pass at the end** with the same coverage: typecheck, lint, `test:db` (154 rules), `test:iot`, `test:firmware`. If a count drops, a test got dropped — stop.
- **Demo mode must still run** after step 2 and after step 6. It's the canary.
- **`ts-hooks.mjs`** resolves `@/` to `src/` — update its root when `src/` moves, and add resolution for the new `@lineup/*` packages the Node tests import.
- **`seed.sql` stays generated** — update the generator's input/output paths, don't hand-edit.
- **Firmware paths** in `test:firmware` and CI must still resolve.
- Don't rewrite logic during the move. Moves and renames only; behaviour-changing work happens in module PRs afterward.

## Done when

- Root `npm run check` is green and covers everything it did before.
- `apps/mobile` runs in demo mode.
- `apps/web` builds and renders its one page using `@lineup/sdk` + `@lineup/theme`.
- No file still imports across a package by relative path (`../../backend`); cross-package imports use `@lineup/*`.
