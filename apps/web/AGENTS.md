# apps/web — agent guide

The Next.js (App Router) web surface: marketing, owner console, turf registration. **Built last** — this week it's a scaffold only (one authed page proving `@lineup/sdk` + `@lineup/theme` reuse). Project-wide rules: root [AGENTS.md](../../AGENTS.md), [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md), [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md).

> This package is scaffolded on Day 1 and left feature-less until after the 7-day mobile sprint ([docs/ROADMAP.md](../../docs/ROADMAP.md)).

## When it's built

- **Same backend, same SDK.** Web talks to the identical Supabase project through `@lineup/sdk` — no web-only data layer, no second set of types. If web needs a query the SDK lacks, add it to the SDK (both clients benefit), don't inline supabase-js here.
- **Auth:** `@supabase/ssr` with httpOnly cookies and PKCE; an `/auth/callback` route; middleware that refreshes the session and enforces role on protected routes. Methods mirror the app (phone, email, Google, Apple). Design: [docs/AUTH.md](../../docs/AUTH.md).
- **Design:** import tokens from `@lineup/theme` so web and app share the Floodlit palette and type scale. Follow the copy rules (turf-not-pitch, one primary action, status-as-words).
- **Server components by default**; client components only where interaction needs them. Never expose the service key to the browser — server-only code (route handlers / server actions) for anything privileged, same trust model as the app.

## Commands (once scaffolded)

```bash
npm run dev     # next dev
npm run build   # next build
npm run lint
```

Nothing here blocks the mobile sprint. Keep it building; don't add features until the roadmap reaches web.
