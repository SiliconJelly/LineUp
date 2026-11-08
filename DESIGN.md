# Turfy design: Matchday

Dhaka plays its football at night, under coloured floodlights on rooftops and in cages. Turfy keeps that light but drops the flat green: **Night** is a deep indigo pitch lit by violet, sky, pink and teal floodlights, and **Day** is a lilac morning with peach, mint and sky-blue light. The light is alive. It drifts slowly and leans as you tilt the phone, and the objects of the game (ball, points coin, kit, boots, cans) float in front of it, so every screen has depth. Each player's kit colour still lights their own card.

## Principles

- **Graphic first, words second.** The few things a screen is for are vivid gradient tiles with a drawn object breaking out of the corner (`Tile`, `Art`): Find me a game, Book a pitch, Buy points, Rent gear, Drinks, I play or I run a turf. Lists are for records, not choices.
- **Depth from motion you cause.** The backdrop (`Backdrop`) has four soft lights at different depths; tilting moves near ones further. Floating objects (`Float`) slide the other way. Off with **Moving light** in Settings or the phone's reduced motion setting. Motion that answers you: tiles press in and spring back, steps slide in from the side you're heading, the code boxes shake when wrong and turn green when right, bars grow once.
- **One thing per screen when you're setting up.** Sign-in and onboarding (`welcome.tsx`, `onboarding.tsx`) ask one question at a time with a step bar, one button at the bottom, and a back arrow that slides the way you came.
- **One action colour.** Volt violet, as a gradient on the primary button. Green means money in or success, red means live or destructive, amber only on scoreboards.
- **Money feels like a bank.** Earnings and points are one bold gradient card each (`MoneyCard`): the number, how it compares, a bar per night, where it's paid out. Points are worth ৳1 each and are always labelled as points.
- **Status is always words.** Live now, Next free 9pm, Not signed in, Verifying. Colour backs the word up and never replaces it.

## Palette (`src/theme/tokens.ts`)

| Token | Night | Day | Use |
| --- | --- | --- | --- |
| bg | `#0A0D1C` | `#F5F3FF` | Under the backdrop |
| surface / surfaceAlt | `#161B36` / `#20264A` | `#FFFFFF` / `#EEEBFA` | Sheets, tab bar, inputs / pressed rows, wells |
| glass / glassLine | 74% indigo / 10% white | 76% white / 10% violet | Cards over the moving light |
| ink / inkDim / inkFaint | `#F5F6FF` / `#BCC1E0` / `#8F95BD` | `#15132B` / `#4E4B6B` / `#66637F` | Text; all pass 4.5:1 on bg and surface |
| accent | `#9B8CFF` (dark text) | `#5B3DF5` (white text) | The action colour; `grad.action` is its button gradient |
| go / live / warn | `#34E3A0` / `#FF5C7A` / `#FFB547` | `#0B7A4B` / `#D7264A` / `#9A5006` | Money in and success / live and destructive / due soon |
| vivid | violet, ocean, teal, coral, berry, turf, ember, sun | same | Tiles. White text on the deep stop is at least 4.9:1; sun takes dark text |
| backdrop | four lights per look | | Tint, position, size, depth and strength of each light |

## Type

- **Big Shoulders Display** for big numbers: ratings, earnings, points, codes, scores and the clock.
- **Anek Bangla** for everything else, Latin and Bangla in one family. Hero headlines are Anek Bangla Bold at 38pt with tight tracking.

## Shape

Cards 24pt, tiles 28pt, sheets 32pt corners. Buttons 54pt tall with an 18pt radius; every tap target at least 44pt. The tab bar has rounded shoulders, and its centre item is the ball on the violet gradient.

## Brand

The mark is a match ball drawn from a centre panel and five edge panels (`BallMark`). `scripts/make-icons.py` draws the app icon, adaptive icon, splash and favicon from the same geometry; the splash background is the Night or Day base colour.
