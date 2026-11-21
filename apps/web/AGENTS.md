# apps/web — agent guide

The Next.js (App Router) web surface: marketing, owner console, turf registration. **Built last** — this week it's a scaffold only (one placeholder page). Project-wide rules: root [AGENTS.md](../../AGENTS.md), [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md), [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md).

> This package is scaffolded on Day 1 and left feature-less until after the 7-day mobile sprint ([docs/ROADMAP.md](../../docs/ROADMAP.md)).

## When it's built

- **Talks to the backend API, not the database.** Web is a pure frontend (frontend → backend API → database): it calls the backend's HTTP endpoints and never imports `@supabase/supabase-js` for app data. It's self-contained — its own types and styling, no shared `packages/`.
- **Auth** goes through the backend's auth endpoints (session in httpOnly cookies). Methods mirror the app (phone, email, Google, Apple). Design: [docs/AUTH.md](../../docs/AUTH.md).
- **Design:** the web app owns its own tokens/styling (the Floodlit palette), kept visually consistent with the mobile app. Follow the copy rules (turf-not-pitch, one primary action, status-as-words).
- **Server components by default**; client components only where interaction needs them. Never expose secrets to the browser.

## Commands (once scaffolded)

```bash
npm run dev     # next dev
npm run build   # next build
npm run lint
```

Nothing here blocks the mobile sprint. Keep it building; don't add features until the roadmap reaches web.
