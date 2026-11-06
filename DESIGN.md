# Turfy design: Floodlit

Dhaka plays its football at night, on rooftops and in cages under floodlights. Turfy is that scene: a deep turf-green night, chalk-white lines, and floodlight gold for the one thing to do next. Each player picks a kit colour, and it lights their own home screen, card and wallet the way a floodlight picks out a player.

## Principles

- **You are the hero.** Home opens on your player card and rating, lit in your kit colour, with your form and balance beside it. Me opens on the full card. The card is built from real games, so it's worth showing off, and Share makes a post-ready image.
- **One signature motion.** The launch: the ball holds on the splash, gets a small wind-up, spins at you and the night parts to both sides to reveal the app (`LaunchCurtain`). Everything else is quiet: presses scale slightly, the card's light sweeps once when it appears, and map pins ripple when they change live. Reduced motion turns all of it into a simple fade.
- **One primary action per screen, in gold.** Find game, Check in, Top up, Register, Pay. Secondary actions are outlined or round icon buttons.
- **Money feels like a bank, not a game.** Wallet uses a big balance, round actions, memberships as cards and dated activity. Test mode is labelled in orange wherever money would move.
- **Status is always words.** Paid, Overdue, Filling, Live, 2 spots. Colour backs the word up and never replaces it.
- **Green means join, gold means act.** Turf green marks open spots and money in; gold is the next action and the empty pitch you could start a game on.

## Palette (`src/theme/tokens.ts`)

| Token | Hex | Use |
| --- | --- | --- |
| bg | `#0B1A14` | Turf at night |
| surface / surfaceAlt | `#12261D` / `#1B3529` | Cards, sheets, tab bar / inputs, pressed rows |
| ink / inkDim / inkFaint | `#F2F5EE` / `#B4C2B8` / `#8A9C90` | Chalk text; secondary; captions (all pass 4.5:1 on bg and surface) |
| accent | `#FFC93C` | Floodlight gold: the one action colour, with dark text on it |
| go | `#3DDC8A` | Open spots, money in, success |
| live | `#FF4D5E` | Bangladesh red, lifted for the dark: live and destructive |
| warn | `#FF9A3D` | Due soon, test mode |
| board | `#06100C` | Scoreboards and referee mode, a step darker than the app |
| KITS | seven colours | Floodlight, Lal, Sobuj, Neel, Golapi, Kamla, Firoza: from rickshaw art |
| tier | bronze, silver, gold, floodlit | Player card gradients |

## Type

- **Big Shoulders Display** for the big moments: ratings, balances, prize money, scores and the clock. Condensed like a stadium board.
- **Anek Bangla** for everything else. It covers Latin and Bangla, so Bengali names render natively.

## Shape

Cards have 20pt corners and a hairline border, no shadows; depth comes from the floodlight glow behind hero content. Buttons are 52pt tall, round action buttons 56pt, and every tap target is at least 44pt. The tab bar's centre item is the ball on a gold disc.

## Brand

The mark is a match ball drawn from a centre panel and five edge panels (`BallMark`). `scripts/make-icons.py` draws the app icon, Android adaptive icon, splash image and favicon from the same geometry, so the splash hands over to the launch animation without a jump.
