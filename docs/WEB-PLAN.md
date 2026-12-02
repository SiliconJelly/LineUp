# LineUp Website — Implementation Plan

> Each phase is self-contained and can run in a separate session.
> Status markers: `[ ]` todo, `[x]` done, `[-]` skipped.

## Phase 1: Foundation + Public API _(current session)_

Backend: add a public (no auth) read endpoint for turfs and tonight's slots.
Web: theme tokens (Floodlit as CSS), fonts, layout shell, API client.
Seed: a script that populates the hosted DB with enough turfs and bookings for every screen.

- [x] `GET /api/public/turfs` — verified turfs with safe columns only (no contact_phone, no staff)
- [x] `GET /api/public/turfs/slots?night=YYYY-MM-DD` — which hours are free/taken per turf
- [x] Rate-limit the public endpoints (IP-only, tighter than authenticated)
- [x] Web: Floodlit CSS custom properties (dark + light), font loading (Teko, Anek Bangla via Google Fonts)
- [x] Web: `<RootLayout>` with meta, viewport, OG tags, dark-mode class toggle
- [x] Web: `lib/api.ts` — typed fetch wrapper pointing at `NEXT_PUBLIC_API_BASE`
- [x] Web: `lib/types.ts` — Turf, Slot, Format (web-owned, matches public API shape)
- [x] Web: global `globals.css` using Floodlit tokens
- [x] Seed: `backend/scripts/seed-web.ts` — inserts 10 turfs with varied slots and a few bookings

## Phase 2: Landing Page + Turf List

The public home page: hero section, turf cards grid, search/filter.

- [x] Hero section with tagline, football-themed illustration (CSS/SVG), CTA
- [x] `TurfCard` component: name, area, formats, price, rating, rooftop badge, amenities
- [x] Turf grid with responsive columns (1 → 2 → 3)
- [x] Filter bar: area dropdown, format chips, rooftop toggle, price sort
- [x] Search by turf name
- [x] Skeleton loading states
- [x] Footer: links, branding, app download CTA
- [x] SEO: per-page metadata, structured data (LocalBusiness)

## Phase 3: Turf Detail + Slot Availability

Individual turf pages with live slot availability.

- [x] `/turfs/[id]` — dynamic route, SSR with ISR (revalidate ~60s)
- [x] Turf header: name, area, address, formats, amenities, rating, price
- [x] Night picker (tonight + next 2 days)
- [x] Slot grid: hours as cards, free (volt) vs taken (dim), past slots greyed
- [x] Mobile responsive slot grid
- [x] Map embed (static image or lightweight map) showing turf location
- [x] "Book this slot" CTA per free slot (links to auth if not signed in)
- [x] Share turf / copy link

## Phase 4: Auth (Sign In / Sign Up)

Minimal auth flow so users can book. Through the backend's `/api/auth`.

- [x] `/auth/signin` page — phone number input, OTP verification
- [x] `/auth/signin` page — email + password option
- [x] Session management: store JWT, refresh token, httpOnly cookie or secure localStorage
- [x] Auth context / hook (`useSession`) for client components
- [x] Protected route wrapper (redirects to sign-in)
- [x] Sign-out
- [x] Onboarding: name, area, position (minimal profile to book)
- [-] Google / Apple social sign-in buttons (needs web OAuth SDK, deferred)

## Phase 5: Booking Flow

Authenticated users can book a slot at a turf.

- [x] "Book slot" action from turf detail (selected night + hour)
- [x] Confirmation dialog: turf, time, price
- [x] `POST /api/turfs/:turf/bookings` call
- [x] Success screen with booking details
- [x] Error handling (slot taken, auth expired, server down)
- [x] "My bookings" page — list the user's bookings from `/api/world`
- [-] Cancel booking (no cancel endpoint for regular bookings; shared slots use matchmaking)

## Phase 6: Polish + Football Theme

Visual polish, football-themed enhancements, responsive QA.

- [x] Animated hero: subtle football field lines, parallax light blobs (Floodlit backdrop CSS)
- [x] Football-themed empty states and illustrations
- [x] Dark / light mode toggle with system preference detection
- [x] Responsive QA across breakpoints (mobile, tablet, desktop)
- [x] Loading and error boundaries
- [x] Accessibility pass (focus, aria, contrast, keyboard nav)
- [x] Performance: reduced-motion, font loading via Google Fonts link
- [x] 404 page
- [x] Favicon and OG image

## Decisions made

| Decision | Choice | Why |
|----------|--------|-----|
| Public turf data | New `/api/public/*` routes, anon Supabase client | No PII exposed; turfs table already grants SELECT to anon |
| No solo play on web v1 | Excluded from scope | User request; reduces complexity |
| Theme approach | CSS custom properties from `floodlit.ts` values | SSR-friendly, no runtime JS for theming |
| Fonts | Google Fonts (Teko, Anek Bangla) via `next/font` or `<link>` | Same as mobile, CDN-fast |
| Component library | shadcn/ui (new-york) + Tailwind CSS v4 | Consistent primitives; hand-written CSS modules stay for layouts |
| Toasts | sonner via `components/ui/sonner.tsx` | User request; themed with Floodlit tokens |
| Auth | Backend's `/api/auth` endpoints, JWT in memory + refresh | Matches mobile's auth flow; httpOnly cookie later |

## Sync notes

- Each phase's `[x]` / `[ ]` markers are the source of truth for progress.
- The backend's public endpoints (Phase 1) must be deployed before Phases 2–3 work against hosted.
- Auth (Phase 4) is required before Booking (Phase 5).
- Phase 6 can run in parallel with Phase 5.
