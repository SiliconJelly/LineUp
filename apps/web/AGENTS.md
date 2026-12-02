# apps/web — agent guide

The Next.js 16 (App Router) website: turf browsing, slot availability, booking. Project-wide rules: root [AGENTS.md](../../AGENTS.md), [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md), [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md). Phased plan: [docs/WEB-PLAN.md](../../docs/WEB-PLAN.md).

## Architecture

- **Talks to the backend API, not the database.** Web is a pure frontend (frontend → backend API → database): it calls the backend's HTTP endpoints and never imports `@supabase/supabase-js` for app data. It's self-contained — its own types and styling, no shared `packages/`.
- **Public API** at `/api/public/turfs` and `/api/public/turfs/slots` (no auth, rate-limited by IP) for unauthenticated turf browsing. Auth endpoints at `/api/auth/*` for booking.
- **UI:** [shadcn/ui](https://ui.shadcn.com) (new-york style) + Tailwind CSS v4. Toasts via **sonner** (`import { toast } from 'sonner'`). The `cn()` helper is in `lib/utils.ts`. Shared primitives live in `components/ui/` (Button, Card, Badge, Input, Skeleton, Toaster). All pages and components use Tailwind utility classes — no CSS modules.
- **Design:** Floodlit palette as CSS custom properties (`globals.css`). Fonts: Teko (display) + Anek Bangla (body) via Google Fonts. Follow the copy rules (turf-not-pitch, one primary action, status-as-words).
- **Server components by default**; client components only where interaction needs them. Never expose secrets to the browser.
- **No solo play** in web v1 — only whole-slot booking.

## Layout

```
app/
  layout.tsx          root layout (fonts, backdrop blobs, meta)
  globals.css         Floodlit tokens + Tailwind v4 @theme + base/component styles
  page.tsx            landing: hero + turf grid
  not-found.tsx       404
  turfs/[id]/page.tsx turf detail + slot grid
  auth/signin/page.tsx  sign-in placeholder (Phase 4)
components/
  Header.tsx          sticky glass header
  Footer.tsx          footer with links
  TurfCard.tsx        turf card for the grid
  FilterBar.tsx       client-side search, area/format/rooftop filters, sort
  TurfCardSkeleton.tsx  shimmer loading skeletons
  ui/button.tsx       Button (primary, secondary, ghost)
  ui/card.tsx         Card (surface + border + hover)
  ui/badge.tsx        Badge (chips — default, active)
  ui/input.tsx        Input (bare, styled via parent)
  ui/skeleton.tsx     Skeleton (shimmer)
  ui/sonner.tsx       Toaster (sonner) wired to Floodlit tokens
lib/
  api.ts              typed fetch wrapper for the public API
  types.ts            Turf, Slot, Format types
  theme.ts            Floodlit JS tokens (for components that need them)
  utils.ts            cn() — clsx + tailwind-merge
```

## Commands

```bash
npm run dev         # next dev
npm run build       # next build
npm run typecheck   # tsc --noEmit
```

## Env

| Var | Purpose |
|-----|---------|
| `NEXT_PUBLIC_API_BASE` | Backend URL (default: `http://localhost:8080`) |

## Seed data for testing

```bash
npm run seed:web    # from repo root; needs SUPABASE_URL + SUPABASE_SECRET_KEY in backend/.env
```

Inserts 10 verified turfs and ~19 bookings for tonight so the public API has data.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
