# My bookings tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Bookings tab in Cups' place listing what you owe, what's next and what you played; Cups hidden.

**Architecture:** A pure grouping function `myBookings` in `src/data/bookings.ts` (tested with `node:test`), rendered by a new tab screen `src/app/(player)/bookings.tsx`. Read-only: no store actions, so demo and live need nothing else.

**Tech Stack:** Expo Router tabs (`expo-router/js-tabs`), Zustand store, the app's `ui` kit.

**Spec:** `docs/superpowers/specs/2026-12-22-my-bookings-design.md`

## Global Constraints
- One volt primary action per screen; "turf" never "pitch"; status in words; motion respects reduced motion.
- Paying stays on `/lobby/[id]` (SharedSlotScreen); this page only links there.

## Review Focus
- Guest seats: several pending shares on one slot show as one row with the summed amount, earliest deadline.
- A confirmed shared slot (Booking with the slot's id) appears once, as a booking.
- A lapsed share (`payUntil` past) or a released slot never shows in To pay.
- A 1am slot belongs to the previous night (`kickoffAt` handles it) and sorts after 11pm.
- Bookings for future nights show in Coming up (Home only shows tonight).

---

### Task 1: `myBookings` grouping
**Files:** Create `apps/mobile/src/data/bookings.ts`, `apps/mobile/src/data/bookings.test.ts`

**Produces:** `myBookings(s: Pick<State,'bookings'|'slots'|'shares'|'lobbies'>, me: string, now: number): { toPay: Row[]; upcoming: Row[]; played: Row[] }` where `Row = { id; turfId; at: number; kind: 'pay'|'booked'|'filling'|'waiting'|'played'; to: { pathname: '/lobby/[id]'|'/booking/[id]'; id }; amount?; payUntil?; paid?; of? }`.

- [ ] Tests for each Review Focus line plus: toPay soonest deadline first, upcoming soonest kickoff first, played newest first and capped at 5.
- [ ] Run `npx tsx --test src/data/bookings.test.ts` → FAIL, implement, → PASS.

### Task 2: Tab screen, tab badge, Cups hidden
**Files:** Create `apps/mobile/src/app/(player)/bookings.tsx`; modify `apps/mobile/src/app/(player)/_layout.tsx`, `apps/mobile/src/app/(player)/index.tsx`.

- [ ] Screen: `Section` per non-empty group with `ListRow`s; empty state "No bookings yet" + volt "Find me a game" → `/find`.
- [ ] Layout: `bookings` tab (`calendar-check-outline`/`calendar-check`) in Cups' slot, `tabBarBadge` = toPay count; cups `href: null` with a comment.
- [ ] Home: comment out the cup banner and its now-unused selectors/imports.
- [ ] `npm run typecheck && npm run lint` in apps/mobile → clean. Commit.
