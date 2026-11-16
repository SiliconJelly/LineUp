# LineUp design: Floodlit

LineUp is a black pitch with a volt-lime line painted on it. **Night** is the brand at full strength: near-black, with stadium-blue and lime light behind frosted glass, like a turf under its floodlights. **Day** is chalk white with soft lime, mint, sky and sun light. Both looks keep the same light alive: it drifts slowly and leans as you tilt the phone, and the objects of the game (ball, points coin, kit, boots, cans) float in front of it, so every screen has depth. Each player's kit colour still lights their own card.

The mark is an **L** leaning into a run with the ball rolling off its foot (`LineUpMark`). Tagline: *Sip. Scan. Go.*

## Principles

- **Graphic first, words second.** The few things a screen is for are vivid tiles with an object breaking out of the corner (`Tile`, `Art`): Find me a game, Book a turf, Scan to buy, Rent gear, I play or I run a turf. Lists are for records, not choices.
- **Turf, not pitch.** Players book a turf, play on the turf, and are best on the turf. One word for the place, everywhere.
- **One volt action per screen.** The primary button is volt lime with black text (`grad.action`, `color.onAction`), in both looks. Everything else steps back: secondary buttons are outlined, tertiary ones are text.
- **Show the real thing.** The drinks machine is drawn as the machine (`MachineArt`): the QR on its screen, the can falling into the tray. What you see on the phone is what you'll see on the turf.
- **Depth from motion you cause.** The backdrop (`Backdrop`) has four soft lights at different depths; tilting moves near ones further. Floating objects (`Float`) slide the other way. Off with **Moving light** in Settings or the phone's reduced motion setting. Motion that answers you: tiles press in and spring back, steps slide in from the side you're heading, the code boxes shake when wrong, the can drops once.
- **One thing per screen when you're setting up.** Sign-in and onboarding ask one question at a time with a step bar, one button at the bottom, and a back arrow that slides the way you came.
- **Money feels like a bank.** Earnings and points are one black card each with a lime edge of light (`MoneyCard`). Points are worth ৳1 each and are always labelled as points.
- **Status is always words.** Live now, Next free 9pm, Within 4 m, Ready, Needs a look. Colour backs the word up and never replaces it.
- **Brands keep their colours.** bKash pink, Nagad orange and Rocket purple appear only on their own pay chips, so players recognise the app they're about to open.

## Objects and products

- **The ball** (`Ball3D`) is a real ball, computed: the 32 panels of a truncated icosahedron curved over a sphere, lit from the top left, with seams, a highlight and a contact shadow. On Find me a game a ring orbits it, volt on dark tiles and black on volt ones.
- **Products are photographed.** Drinks the machines sell show the real can (`assets/images/products`, WebP with a clean cut-out), so a Red Bull looks like a Red Bull. Everything else stays drawn.

## The player card

Our own shape, not a copy of anyone's: a cut-corner shield whose photo window leans like the L. Rating, position, flag and team badge down the left; the photo (or the shirt in the player's kit colour, with their number) on the right; the name; six attributes in two columns with a rule between; the mark and tier at the point. Bronze, Silver and Gold are foiled metal with mowing lines that lean the same way. **Floodlit** is the special: black, volt edges, volt light from the top corner. A light sweeps across when the card appears and when it's tapped.

## Matchday

When a player's slot is on, home stops being a menu. The board leads: a big volt clock in Big Shoulders (to kick-off, the match clock, or time left on the turf), the score, the player's own numbers as chips, one button. The Red Bull card follows, stadium blue with the can breaking out of it, and a volt **Scan to buy**.

## Palette (`src/theme/tokens.ts`)

| Token | Night | Day | Use |
| --- | --- | --- | --- |
| bg | `#0B0D0C` | `#F4F6EF` | Under the backdrop |
| surface / surfaceAlt | `#161A18` / `#212622` | `#FFFFFF` / `#E9EDE2` | Sheets, tab bar, inputs / pressed rows, wells |
| glass / glassLine | 78% carbon / 9% white | 80% white / 8% ink | Cards over the moving light |
| ink / inkDim / inkFaint | `#F4F7F2` / `#BAC3B8` / `#8C968A` | `#0E110C` / `#454C40` / `#5F6759` | Text; all pass 4.5:1 on bg and surface |
| accent | `#C6F432` volt (black text on it) | `#3F6B00` deep volt (white text on it) | Text, icons, chips and selection. Night's accent is the brand lime; Day deepens it so text in it passes 5.9:1 |
| grad.action / onAction | `#DBFF5C` → `#A8E01F`, black text | `#D4FA4A` → `#A3D91A`, black text | The one primary button, the tab ball |
| go / live / warn | `#4ADE9A` / `#FF5C6C` / `#FFB547` | `#0B7A4B` / `#D7263D` / `#9A5006` | Money in and success (mint, never confused with volt) / live and destructive / due soon |
| vivid | volt, carbon, ocean, teal, coral, berry, turf, ember, sun, violet | same | Tiles. White text on the deep stop is at least 4.9:1; volt and sun take black |
| backdrop | stadium blue, lime, emerald, teal | lime, sky, mint, sun | Tint, position, size, depth and strength of each light |

## Type

- **Big Shoulders Display** for big numbers: ratings, earnings, points, prices, codes, scores and the clock.
- **Anek Bangla** for everything else, Latin and Bangla in one family. The wordmark is Anek Bangla SemiBold with tight tracking.

## Shape

Cards 24pt, tiles 28pt, sheets 32pt corners. Buttons 54pt tall with an 18pt radius; every tap target at least 44pt. The tab bar has rounded shoulders, and its centre item is the ball on the volt gradient.

## Brand

`LineUpMark` draws the L (a slanted stem and foot) and the ball (a ring with a hexagon panel) from shared geometry (`MARK` in `src/components/brand.tsx`). `scripts/make-icons.py` draws the app icon (volt on black with a lime glow), the Android adaptive and monochrome layers, the Night splash (volt), the Day splash (black on chalk, like the white app icon) and the favicon from the same numbers.
