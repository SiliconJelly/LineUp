# My bookings tab, Cups hidden (v1)

## Why
Players can't easily see which turf slots they're in, what's next, or which seats they still have to pay for. Home shows only tonight's slot you booked yourself; an unpaid seat shows only as a "to pay" badge on the Play now tile. Cups launches later.

## Goals
- One tab, **Bookings**, in the bottom bar where Cups was: Home · Bookings · Play · Points · Me.
- Three groups on it:
  - **To pay**: seats you were approved for and haven't paid (`shares` pending, `payUntil` in the future), and slots you're holding whose own share isn't paid (`slots` status `pending`). Row: turf, night + time, amount, "Pay by 9:42pm". Opens `/lobby/[slotId]`, where paying already works.
  - **Coming up**: bookings you booked or are on the roster of that haven't ended, slots you've paid into that aren't confirmed yet ("Filling: 6 of 10 paid"), and open games you joined ("Waiting for players"). Soonest first. Opens `/booking/[id]` or `/lobby/[id]`.
  - **Played**: your last 5 bookings that have ended, newest first. Opens `/booking/[id]`.
- Red badge on the tab with the To pay count.
- Empty state: "No bookings yet" + one volt "Find me a game".

## Non-goals
- No new store actions or backend changes: the page only reads `bookings`, `slots`, `shares`, `lobbies`, so demo and live both work as they are.
- No full history, filters or search.

## Cups
- Tab hidden (`href: null`, commented, one line to bring back). `cups.tsx` and `tournament/[id]` stay in the repo.
- Gold "৳X to win" cup banner on Home commented out.
- Referee cup fixtures left as they are (only show if a fixture is assigned).

## Approaches
1. **Bookings tab in Cups' slot (picked):** one tap from anywhere; unpaid count visible on every screen.
2. A "My bookings" row on Me opening the page: quieter, but players must know to look there.

## Left to the builder
Row layout from the existing `ListRow`/`Section` kit; status words follow DESIGN.md (words first, colour backing).
