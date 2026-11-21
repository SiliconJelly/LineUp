import { scheme } from './scheme';

/**
 * LineUp design tokens: lime, black and white.
 *
 * Three colours carry the whole app, the way a boot wall does: volt lime for
 * the thing to do, black and white for everything else. Red is kept for live
 * and destructive, because it has to be. The two themes are two materials:
 *
 * - Light is glass. White panes that blur what's behind them, a bright top
 *   edge, soft shadow, capsule controls and a floating tab bar.
 * - Dark is glass too, tinted smoke: the same blur, rim light and floating
 *   capsule bar over a black screen with lime light behind it, and two-tone
 *   icons that glow instead of fill.
 *
 * `accent` is the lime that's safe for text and icons on that theme's surfaces.
 */

const dark = {
  /** App background: black, with lime light behind the glass. */
  bg: '#090A09',
  /** Sheets, tab bar, inputs: the first tonal step up. */
  surface: '#151815',
  /** Pressed rows, segmented tracks, icon wells: the second step. */
  surfaceAlt: '#212521',
  /** Cards over the moving light: tonal, barely see-through. */
  glass: 'rgba(28, 34, 28, 0.5)',
  glassLine: 'rgba(255, 255, 255, 0.14)',

  /** Primary text. 19:1 on bg. */
  ink: '#F5F7F2',
  /** Secondary text. 11:1 on bg. */
  inkDim: '#BCC3B8',
  /** Captions and placeholders. 6.4:1 on bg, 5.7:1 on surface. */
  inkFaint: '#8C948A',
  line: 'rgba(245, 247, 242, 0.09)',
  lineStrong: 'rgba(245, 247, 242, 0.22)',

  /** Volt lime. Text and icons in it read 15:1 on bg; black text on it, 15:1. */
  accent: '#C6F432',
  onAccent: '#090A09',
  accentSoft: 'rgba(198, 244, 50, 0.14)',
  /** Text on the volt action gradient (`grad.action`), in both themes. */
  onAction: '#090A09',

  /** Money in, open spots, success: the same lime. Always paired with an icon or words. */
  go: '#C6F432',
  goSoft: 'rgba(198, 244, 50, 0.14)',

  /** Live and destructive. */
  live: '#FF5C6C',
  liveSoft: 'rgba(255, 92, 108, 0.16)',
  /** Needs a look soon: plain white on a white wash, with an icon saying what. */
  warn: '#FFFFFF',
  warnSoft: 'rgba(255, 255, 255, 0.12)',
  /** Cold: a chilled cooler. 15:1 on bg. */
  ice: '#DDE9F0',
  /** A referee's yellow card is yellow. Nothing else is. */
  yellowCard: '#F5C518',

  /** The scoreboard: a step darker than the app. */
  board: '#050605',
  boardRaised: '#161A16',
  onBoard: '#FFFFFF',
  onBoardDim: '#A6AEA3',
  boardLine: 'rgba(255, 255, 255, 0.12)',
  /** The clock and the winner on scoreboards: volt. */
  flood: '#C6F432',

  /** Behind sheets and dialogs. */
  scrim: 'rgba(3, 4, 3, 0.74)',
};

const light: typeof dark = {
  /** App background: a cool white the glass can sit above. */
  bg: '#ECEFE8',
  surface: '#FFFFFF',
  surfaceAlt: '#E6EAE0',
  /** A pane of glass: white you can see the light through. */
  glass: 'rgba(255, 255, 255, 0.64)',
  /** The bright edge where the pane catches the light. */
  glassLine: 'rgba(255, 255, 255, 0.92)',

  /** Primary text. 17:1 on bg. */
  ink: '#0B0D0A',
  /** Secondary text. 8.4:1 on bg. */
  inkDim: '#3F463B',
  /** Captions and placeholders. 5.2:1 on bg. */
  inkFaint: '#5A6254',
  line: 'rgba(11, 13, 10, 0.09)',
  lineStrong: 'rgba(11, 13, 10, 0.2)',

  /** Volt deepened for daylight so text and icons in it pass: 5.6:1 on bg. White text on it, 6.4:1. */
  accent: '#3F6B00',
  onAccent: '#FFFFFF',
  accentSoft: 'rgba(120, 180, 0, 0.16)',
  onAction: '#090A09',

  go: '#3F6B00',
  goSoft: 'rgba(120, 180, 0, 0.16)',

  live: '#D7263D',
  liveSoft: '#FDE8EB',
  warn: '#0B0D0A',
  warnSoft: 'rgba(11, 13, 10, 0.07)',
  /** Cold: a chilled cooler. 8:1 on bg. */
  ice: '#34444E',
  yellowCard: '#F5C518',

  /** The scoreboard stays a night board in daylight too. */
  board: '#0B0D0A',
  boardRaised: '#1C201A',
  onBoard: '#FFFFFF',
  onBoardDim: '#AEB6AB',
  boardLine: 'rgba(255, 255, 255, 0.14)',
  flood: '#C6F432',

  scrim: 'rgba(11, 13, 10, 0.38)',
};

export type Palette = { [K in keyof typeof dark]: string };
/** Both palettes, for previews that show a theme you aren't in. */
export const palettes = { dark, light } as const;

/**
 * The active palette. Reads go to dark or light depending on the scheme the
 * app is running in (src/theme/scheme.ts), so `color.ink` is always right.
 */
export const color = new Proxy({} as Palette, { get: (_, k: string) => (scheme() === 'light' ? light : dark)[k as keyof Palette] });

type Pair = readonly [string, string];

const gradDark = {
  /** The primary button, the tab ball, the moments that matter. `color.onAction` on it. */
  action: ['#DBFF5C', '#A8E01F'] as Pair,
  /** Balance and earnings cards: a black card with a lime edge of light. White text. */
  money: ['#2C3A12', '#090A09'] as Pair,
};
const gradLight: typeof gradDark = {
  action: ['#D6FB4E', '#A6E01B'] as Pair,
  money: ['#263311', '#0B0D0A'] as Pair,
};
export const gradients = { dark: gradDark, light: gradLight } as const;
/** Gradients that follow the theme. Text on `action` is `color.onAction`; on `money`, white. */
export const grad = new Proxy({} as typeof gradDark, { get: (_, k: string) => (scheme() === 'light' ? gradLight : gradDark)[k as keyof typeof gradDark] });

/** The three tile materials, and a deep lime for when two lime tiles sit side by side. */
const LIME = { from: '#DBFF5C', to: '#A6E01B', ink: '#090A09' } as const;
const BLACK = { from: '#2A2F2A', to: '#090A09', ink: '#FFFFFF' } as const;
const WHITE = { from: '#FFFFFF', to: '#E4E9DE', ink: '#090A09' } as const;
const PINE = { from: '#3F5C0B', to: '#17240A', ink: '#DBFF5C' } as const;

/**
 * Tiles: the big pressable cards on home, the shop, sign-up and the owner's
 * money. Lime, black or white, the same in both themes. The names are from
 * when tiles came in nine colours; each now points at one of the three.
 */
export const vivid = {
  /** The brand tile: volt lime, black text. */
  volt: LIME,
  /** Black with white text, for quieter tiles beside volt. */
  carbon: BLACK,
  violet: BLACK,
  ocean: BLACK,
  teal: PINE,
  coral: WHITE,
  berry: PINE,
  turf: LIME,
  ember: WHITE,
  sun: LIME,
} as const;
export type Vivid = keyof typeof vivid;

/**
 * The coloured light behind every screen. Big soft discs at different depths,
 * so they slide at different speeds when the phone tilts. Night uses deep
 * saturated light, Day uses pastels.
 */
export const backdrop = {
  dark: {
    base: '#090A09',
    blobs: [
      { tint: '#A6E01B', x: 0.9, y: 0.04, r: 0.62, depth: 1.0, alpha: 0.5 },
      { tint: '#FFFFFF', x: 0.02, y: 0.22, r: 0.46, depth: 0.6, alpha: 0.12 },
      { tint: '#5C8F10', x: 0.92, y: 0.82, r: 0.58, depth: 0.85, alpha: 0.4 },
      { tint: '#C6F432', x: 0.0, y: 0.94, r: 0.5, depth: 0.45, alpha: 0.26 },
    ],
  },
  light: {
    base: '#ECEFE8',
    blobs: [
      { tint: '#C6F432', x: 0.06, y: 0.04, r: 0.6, depth: 1.0, alpha: 0.62 },
      { tint: '#FFFFFF', x: 0.98, y: 0.2, r: 0.56, depth: 0.6, alpha: 0.95 },
      { tint: '#A6E01B', x: 0.92, y: 0.8, r: 0.52, depth: 0.85, alpha: 0.4 },
      { tint: '#0B0D0A', x: 0.0, y: 0.92, r: 0.5, depth: 0.45, alpha: 0.1 },
    ],
  },
} as const;

/**
 * Kit colours a player can pick: volt, white and black first, then a few team
 * colours. A kit is a shirt, so it's the one place other colours appear.
 */
export const KITS = [
  { id: 'volt', name: 'Volt', hex: '#C6F432' },
  { id: 'beguni', name: 'Beguni', hex: '#8B6CFF' },
  { id: 'shada', name: 'Shada', hex: '#F5F7F2' },
  { id: 'lal', name: 'Lal', hex: '#FF4D5E' },
  { id: 'sobuj', name: 'Sobuj', hex: '#3DDC8A' },
  { id: 'neel', name: 'Neel', hex: '#4F8BFF' },
  { id: 'golapi', name: 'Golapi', hex: '#FF5FB0' },
  { id: 'kalo', name: 'Kalo', hex: '#2A2F2A' },
  { id: 'firoza', name: 'Firoza', hex: '#2CCFD1' },
] as const;

export const DEFAULT_KIT = KITS[0].hex;

/** Player card tiers, by overall rating: carbon, then chalk, then volt. Top to bottom. */
export const tier = {
  bronze: { name: 'Carbon', from: '#454B45', to: '#121512', ink: '#FFFFFF', min: 0 },
  silver: { name: 'Chalk', from: '#FFFFFF', to: '#C4CAC0', ink: '#0B0D0A', min: 65 },
  gold: { name: 'Volt', from: '#E4FF73', to: '#93CC12', ink: '#0B0D0A', min: 75 },
  /** In-form players: a night card with their kit glowing through. */
  floodlit: { name: 'Floodlit', from: '#2C3A12', to: '#050605', ink: '#FFFFFF', min: 0 },
} as const;

/** Bangladesh flag, for the nationality mark on player cards and the phone field. */
export const flagBD = { green: '#006A4E', red: '#F42A41' } as const;

const mapDark = {
  land: '#131715',
  water: '#17324A',
  park: '#16281C',
  airport: '#181C19',
  road: '#272E29',
  roadEdge: '#0B0D0C',
  /** 5.6:1 on land. */
  label: '#939D91',
  /** You are here. */
  me: '#F4F7F2',
};

const mapLight: typeof mapDark = {
  land: '#ECEFE6',
  water: '#CFE3F2',
  park: '#D6EFD0',
  airport: '#E3E6DD',
  road: '#FFFFFF',
  roadEdge: '#D6DBCD',
  /** 5.3:1 on land. */
  label: '#5B6356',
  me: '#0E110C',
};

/** The neighbourhood map: black at night, chalk paper by day. Quiet so pins carry the information. */
export const mapColor = new Proxy({} as typeof mapDark, { get: (_, k: string) => (scheme() === 'light' ? mapLight : mapDark)[k as keyof typeof mapDark] });

/** Initials sit on these. Deep tints with light text at night, soft tints with ink text by day. */
export const avatarTint = (i: number) =>
  (scheme() === 'light' ? ['#E3F6B4', '#FFFFFF', '#DCE1D6', '#D2EE8E', '#F1F4EC', '#C9CFC3'] : ['#34451A', '#2A2F2A', '#3D433D', '#46601A', '#1C201C', '#555C54']).at(i % 6)!;

export const font = {
  /** Big moments: ratings, scores, balances, the clock. Condensed like a stadium board. */
  display: 'BigShouldersDisplay_800ExtraBold',
  displayMedium: 'BigShouldersDisplay_600SemiBold',
  /** Anek Bangla carries Latin and Bangla script in one modern grotesque. */
  body: 'AnekBangla_400Regular',
  bodyMedium: 'AnekBangla_500Medium',
  bodySemi: 'AnekBangla_600SemiBold',
  bodyBold: 'AnekBangla_700Bold',
} as const;

/** Type scale (pt). */
export const size = {
  caption: 13,
  label: 14,
  body: 16,
  headline: 17,
  title: 22,
  largeTitle: 30,
  numeral: 28,
  score: 72,
} as const;

/** 4pt spacing rhythm. */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  md: 14,
  card: 24,
  tile: 28,
  sheet: 32,
  pill: 999,
} as const;

/**
 * What each theme is made of. Components read this instead of asking which
 * theme is on, so Light and Dark differ in material and shape, not only colour.
 */
const lookDark = {
  /** Duotone at night: a solid line over a soft fill, like glass over light. */
  iconWeight: 'duotone' as 'bold' | 'duotone',
  /** Both themes are glass: bars, sheets and cards blur what's behind them. */
  blur: true,
  cardRadius: 28,
  buttonRadius: 999,
  buttonPressedRadius: 999,
  buttonHeight: 56,
  /** A capsule of glass floating above the screen. */
  tabBar: 'float' as 'bar' | 'float',
  cardShadow: '0 1px 0 rgba(255, 255, 255, 0.06) inset, 0 12px 32px rgba(0, 0, 0, 0.45)',
  /** The bright rim where a pane catches the light. */
  edge: 'rgba(255, 255, 255, 0.2)',
  /** A chosen chip or option: lime at night, black by day. */
  pick: '#C6F432',
  onPick: '#090A09',
  /** Blur tint and the wash laid over it, for bars and sheets. */
  blurTint: 'dark' as 'light' | 'dark',
  blurAmount: 60,
  paneWash: 'rgba(22, 27, 22, 0.52)',
  paneWashFlat: 'rgba(22, 27, 22, 0.94)',
  /** The lozenge behind the active tab, and the chosen segment. */
  lozenge: 'rgba(198, 244, 50, 0.16)',
  lozengeLine: 'rgba(198, 244, 50, 0.45)',
  lozengeShadow: '0 0 16px rgba(198, 244, 50, 0.18)',
  segOn: { backgroundColor: 'rgba(255, 255, 255, 0.14)', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)' } as { backgroundColor: string; boxShadow: string },
  floatShadow: '0 14px 36px rgba(0, 0, 0, 0.55), 0 1px 2px rgba(0, 0, 0, 0.4)',
  liftShadow: '0 8px 24px rgba(198, 244, 50, 0.26)',
  /** Highlight along the top of a lime button. */
  shine: 'rgba(255, 255, 255, 0.34)',
};
const lookLight: typeof lookDark = {
  iconWeight: 'bold',
  blur: true,
  cardRadius: 26,
  buttonRadius: 999,
  buttonPressedRadius: 999,
  buttonHeight: 54,
  tabBar: 'float',
  cardShadow: '0 1px 1px rgba(11, 13, 10, 0.04), 0 10px 28px rgba(11, 13, 10, 0.09)',
  edge: 'rgba(255, 255, 255, 0.92)',
  pick: '#0B0D0A',
  onPick: '#FFFFFF',
  blurTint: 'light',
  blurAmount: 48,
  paneWash: 'rgba(255, 255, 255, 0.5)',
  paneWashFlat: 'rgba(255, 255, 255, 0.92)',
  lozenge: 'rgba(255, 255, 255, 0.86)',
  lozengeLine: '#FFFFFF',
  lozengeShadow: '0 2px 8px rgba(11, 13, 10, 0.10)',
  segOn: { backgroundColor: '#FFFFFF', boxShadow: '0 2px 8px rgba(11, 13, 10, 0.10)' },
  floatShadow: '0 10px 30px rgba(11, 13, 10, 0.16), 0 1px 2px rgba(11, 13, 10, 0.08)',
  liftShadow: '0 8px 20px rgba(120, 180, 0, 0.32)',
  shine: 'rgba(255, 255, 255, 0.42)',
};
export const look = new Proxy({} as typeof lookDark, { get: (_, k: string) => (scheme() === 'light' ? lookLight : lookDark)[k as keyof typeof lookDark] });

/** Motion tokens (ms). */
export const motion = {
  /** The splash ball's spin and settle. */
  launch: 720,
  /** One slow lap of the backdrop's drifting light. */
  drift: 18000,
} as const;

/** Springs for things that move because you touched them. */
export const spring = {
  /** Press-in and release on tiles and buttons. */
  press: { damping: 18, stiffness: 320, mass: 0.6 },
  /** A step sliding in. */
  step: { damping: 22, stiffness: 180, mass: 0.9 },
} as const;
