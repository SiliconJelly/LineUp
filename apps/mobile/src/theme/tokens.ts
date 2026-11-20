import { scheme } from './scheme';

/**
 * LineUp design tokens: "Floodlit".
 *
 * Black pitch, volt-lime line. Night is the brand at full strength: near-black
 * with stadium-blue and lime light behind the glass. Day is chalk white with
 * soft lime, mint and sky light. Behind every screen the light drifts and
 * leans as you tilt the phone (see Backdrop). The big action is always volt
 * lime with black text; `accent` is the version of it that's safe for text and
 * icons on that theme's surfaces.
 */

const dark = {
  /** App background: a black pitch, not a green one. */
  bg: '#0B0D0C',
  /** Sheets, tab bar, inputs: opaque. */
  surface: '#161A18',
  /** Pressed rows, segmented tracks, icon wells. */
  surfaceAlt: '#212622',
  /** Cards floating over the moving light. */
  glass: 'rgba(22, 26, 24, 0.78)',
  glassLine: 'rgba(255, 255, 255, 0.09)',

  /** Primary text. 18.6:1 on bg. */
  ink: '#F4F7F2',
  /** Secondary text. 11.2:1 on bg. */
  inkDim: '#BAC3B8',
  /** Captions and placeholders. 6.4:1 on bg, 5.7:1 on surface. */
  inkFaint: '#8C968A',
  line: 'rgba(244, 247, 242, 0.09)',
  lineStrong: 'rgba(244, 247, 242, 0.22)',

  /** Volt lime. Text and icons in it read 15:1 on bg; black text on it, 15:1. */
  accent: '#C6F432',
  onAccent: '#0B0D0C',
  accentSoft: 'rgba(198, 244, 50, 0.14)',
  /** Text on the volt action gradient (`grad.action`), in both themes. */
  onAction: '#0B0D0C',

  /** Money in, open spots, success. Mint, so it never reads as the brand lime. */
  go: '#4ADE9A',
  goSoft: 'rgba(74, 222, 154, 0.14)',

  /** Live and destructive. */
  live: '#FF5C6C',
  liveSoft: 'rgba(255, 92, 108, 0.16)',
  /** Payment due soon. */
  warn: '#FFB547',
  warnSoft: 'rgba(255, 181, 71, 0.15)',
  yellowCard: '#F5C518',

  /** The scoreboard: a step darker than the app. */
  board: '#060807',
  boardRaised: '#171C18',
  onBoard: '#FFFFFF',
  onBoardDim: '#A4AEA2',
  boardLine: 'rgba(255, 255, 255, 0.12)',
  /** Stadium amber, only on scoreboards: the clock, the winner. */
  flood: '#FFC93C',

  /** Behind sheets and dialogs. */
  scrim: 'rgba(3, 4, 3, 0.74)',
};

const light: typeof dark = {
  /** App background: chalk with a trace of lime. */
  bg: '#F4F6EF',
  surface: '#FFFFFF',
  surfaceAlt: '#E9EDE2',
  glass: 'rgba(255, 255, 255, 0.8)',
  glassLine: 'rgba(14, 17, 12, 0.08)',

  /** Primary text. 17.9:1 on bg. */
  ink: '#0E110C',
  /** Secondary text. 8.6:1 on bg. */
  inkDim: '#454C40',
  /** Captions and placeholders. 5.6:1 on bg. */
  inkFaint: '#5F6759',
  line: 'rgba(14, 17, 12, 0.09)',
  lineStrong: 'rgba(14, 17, 12, 0.2)',

  /** Volt deepened for daylight so text and icons in it pass: 5.9:1 on bg. White text on it, 6.4:1. */
  accent: '#3F6B00',
  onAccent: '#FFFFFF',
  accentSoft: 'rgba(110, 170, 0, 0.13)',
  onAction: '#0B0D0C',

  /** 5.4:1 on white. */
  go: '#0B7A4B',
  goSoft: 'rgba(11, 122, 75, 0.11)',

  live: '#D7263D',
  liveSoft: '#FDE8EB',
  warn: '#9A5006',
  warnSoft: '#FFF1DE',
  yellowCard: '#F5C518',

  /** The scoreboard stays a night board in daylight too. */
  board: '#0E110C',
  boardRaised: '#1E231C',
  onBoard: '#FFFFFF',
  onBoardDim: '#AEB7AB',
  boardLine: 'rgba(255, 255, 255, 0.14)',
  flood: '#FFC93C',

  scrim: 'rgba(14, 17, 12, 0.42)',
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
  money: ['#2C3A12', '#0B0D0C'] as Pair,
};
const gradLight: typeof gradDark = {
  action: ['#D4FA4A', '#A3D91A'] as Pair,
  money: ['#263311', '#0E110C'] as Pair,
};
export const gradients = { dark: gradDark, light: gradLight } as const;
/** Gradients that follow the theme. Text on `action` is `color.onAction`; on `money`, white. */
export const grad = new Proxy({} as typeof gradDark, { get: (_, k: string) => (scheme() === 'light' ? gradLight : gradDark)[k as keyof typeof gradDark] });

/**
 * Vivid tiles: the big pressable cards on home, the shop, sign-up and the
 * owner's money. Same in both themes. White text on the second stop is at
 * least 4.9:1; `sun` takes dark text.
 */
export const vivid = {
  /** The brand tile: volt lime, black text. */
  volt: { from: '#DBFF5C', to: '#9BD21A', ink: '#0B0D0C' },
  /** Black glass with white text, for quieter tiles beside volt. */
  carbon: { from: '#2E3530', to: '#0B0D0C', ink: '#FFFFFF' },
  violet: { from: '#8B6CFF', to: '#4B2FE0', ink: '#FFFFFF' },
  ocean: { from: '#3B82F6', to: '#1D4ED8', ink: '#FFFFFF' },
  teal: { from: '#2DD4BF', to: '#0F766E', ink: '#FFFFFF' },
  coral: { from: '#FF7A8A', to: '#D6265A', ink: '#FFFFFF' },
  berry: { from: '#F472B6', to: '#B8237A', ink: '#FFFFFF' },
  turf: { from: '#4ADE80', to: '#15803D', ink: '#FFFFFF' },
  ember: { from: '#FB923C', to: '#C2410C', ink: '#FFFFFF' },
  sun: { from: '#FFD166', to: '#FFB020', ink: '#1A1200' },
} as const;
export type Vivid = keyof typeof vivid;

/**
 * The coloured light behind every screen. Big soft discs at different depths,
 * so they slide at different speeds when the phone tilts. Night uses deep
 * saturated light, Day uses pastels.
 */
export const backdrop = {
  dark: {
    base: '#0B0D0C',
    blobs: [
      { tint: '#1D4ED8', x: 0.92, y: 0.04, r: 0.6, depth: 1.0, alpha: 0.42 },
      { tint: '#A8E01F', x: 0.06, y: 0.16, r: 0.5, depth: 0.6, alpha: 0.26 },
      { tint: '#10B981', x: 0.88, y: 0.82, r: 0.55, depth: 0.85, alpha: 0.24 },
      { tint: '#0EA5A4', x: 0.04, y: 0.92, r: 0.5, depth: 0.45, alpha: 0.22 },
    ],
  },
  light: {
    base: '#F4F6EF',
    blobs: [
      { tint: '#D9F99D', x: 0.08, y: 0.05, r: 0.62, depth: 1.0, alpha: 0.9 },
      { tint: '#BAE6FD', x: 0.98, y: 0.18, r: 0.52, depth: 0.6, alpha: 0.72 },
      { tint: '#A7F3D0', x: 0.88, y: 0.8, r: 0.56, depth: 0.85, alpha: 0.66 },
      { tint: '#FDE68A', x: 0.02, y: 0.88, r: 0.52, depth: 0.45, alpha: 0.5 },
    ],
  },
} as const;

/**
 * Kit colours a player can pick. Drawn from Dhaka's rickshaw art: loud, warm,
 * hand-painted. The chosen one lights your home screen and your player card.
 */
export const KITS = [
  { id: 'volt', name: 'Volt', hex: '#C6F432' },
  { id: 'beguni', name: 'Beguni', hex: '#8B6CFF' },
  { id: 'flood', name: 'Floodlight', hex: '#FFC93C' },
  { id: 'lal', name: 'Lal', hex: '#FF4D5E' },
  { id: 'sobuj', name: 'Sobuj', hex: '#3DDC8A' },
  { id: 'neel', name: 'Neel', hex: '#4F8BFF' },
  { id: 'golapi', name: 'Golapi', hex: '#FF5FB0' },
  { id: 'kamla', name: 'Kamla', hex: '#FF8A3D' },
  { id: 'firoza', name: 'Firoza', hex: '#2CCFD1' },
] as const;

export const DEFAULT_KIT = KITS[0].hex;

/** Player card tiers, by overall rating. Metallic gradients, top to bottom. */
export const tier = {
  bronze: { name: 'Bronze', from: '#E7AE7E', to: '#8E5230', ink: '#2A1508', min: 0 },
  silver: { name: 'Silver', from: '#EEF2F5', to: '#9AA7B3', ink: '#1A2229', min: 65 },
  gold: { name: 'Gold', from: '#FFE7A0', to: '#C9932B', ink: '#2B1E05', min: 75 },
  /** In-form players: a night card with their kit glowing through. */
  floodlit: { name: 'Floodlit', from: '#2C3A12', to: '#060807', ink: '#FFFFFF', min: 0 },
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
  (scheme() === 'light' ? ['#E6F5C8', '#DCEBFF', '#FFE3D6', '#F8DDF0', '#D9F3EA', '#FFF0C9'] : ['#34451A', '#1E3F7A', '#6B3A2E', '#5E2D66', '#1F5566', '#5C4A1E']).at(i % 6)!;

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
