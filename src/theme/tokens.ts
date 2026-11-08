import { scheme } from './scheme';

/**
 * Turfy design tokens: "Matchday".
 *
 * Two looks, one system. Night is a deep indigo pitch lit by coloured
 * floodlights; Day is a bright lilac morning with pastel light. Behind every
 * screen the light drifts and leans as you tilt the phone (see Backdrop), and
 * cards sit on it like frosted glass. Action is one violet colour, money is
 * green, live is red. Kit colours still light each player's own card.
 */

const dark = {
  /** App background: an indigo night, never flat green. */
  bg: '#0A0D1C',
  /** Sheets, tab bar, inputs: opaque. */
  surface: '#161B36',
  /** Pressed rows, segmented tracks, icon wells. */
  surfaceAlt: '#20264A',
  /** Cards floating over the coloured backdrop. */
  glass: 'rgba(24, 29, 60, 0.74)',
  glassLine: 'rgba(255, 255, 255, 0.10)',

  /** Primary text. 17.9:1 on bg. */
  ink: '#F5F6FF',
  /** Secondary text. 10.9:1 on bg, 9.5:1 on surface. */
  inkDim: '#BCC1E0',
  /** Captions and placeholders. 6.6:1 on bg, 5.8:1 on surface. */
  inkFaint: '#8F95BD',
  line: 'rgba(245, 246, 255, 0.09)',
  lineStrong: 'rgba(245, 246, 255, 0.22)',

  /** Volt violet: the action colour. Dark text on it, 7:1. */
  accent: '#9B8CFF',
  onAccent: '#0A0D1C',
  accentSoft: 'rgba(155, 140, 255, 0.16)',

  /** Money in, open spots, success. */
  go: '#34E3A0',
  goSoft: 'rgba(52, 227, 160, 0.14)',

  /** Live and destructive. */
  live: '#FF5C7A',
  liveSoft: 'rgba(255, 92, 122, 0.16)',
  /** Payment due soon. */
  warn: '#FFB547',
  warnSoft: 'rgba(255, 181, 71, 0.15)',
  yellowCard: '#F5C518',

  /** The scoreboard: a step darker than the app. */
  board: '#070914',
  boardRaised: '#171C3A',
  onBoard: '#FFFFFF',
  onBoardDim: '#A6ABCF',
  boardLine: 'rgba(255, 255, 255, 0.12)',
  /** Stadium amber, only on scoreboards: the clock, the winner. */
  flood: '#FFC93C',

  /** Behind sheets and dialogs. */
  scrim: 'rgba(4, 5, 14, 0.72)',
};

const light: typeof dark = {
  /** App background: a lilac morning. */
  bg: '#F5F3FF',
  surface: '#FFFFFF',
  surfaceAlt: '#EEEBFA',
  glass: 'rgba(255, 255, 255, 0.76)',
  glassLine: 'rgba(91, 61, 245, 0.10)',

  /** Primary text. 16.5:1 on bg. */
  ink: '#15132B',
  /** Secondary text. 7.5:1 on bg. */
  inkDim: '#4E4B6B',
  /** Captions and placeholders. 5.2:1 on bg. */
  inkFaint: '#66637F',
  line: 'rgba(21, 19, 43, 0.09)',
  lineStrong: 'rgba(21, 19, 43, 0.2)',

  /** Volt violet, deepened for daylight. White text on it, 6.1:1. */
  accent: '#5B3DF5',
  onAccent: '#FFFFFF',
  accentSoft: 'rgba(91, 61, 245, 0.10)',

  /** 5.4:1 on white. */
  go: '#0B7A4B',
  goSoft: 'rgba(11, 122, 75, 0.11)',

  live: '#D7264A',
  liveSoft: '#FDE8EE',
  warn: '#9A5006',
  warnSoft: '#FFF1DE',
  yellowCard: '#F5C518',

  /** The scoreboard stays a night board in daylight too. */
  board: '#15132B',
  boardRaised: '#24214A',
  onBoard: '#FFFFFF',
  onBoardDim: '#B3B0D6',
  boardLine: 'rgba(255, 255, 255, 0.14)',
  flood: '#FFC93C',

  scrim: 'rgba(21, 19, 43, 0.42)',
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
  /** The primary button and the moments that matter. Dark text on it. */
  action: ['#A99BFF', '#62D9F2'] as Pair,
  /** Balance and earnings cards. White text sits on the deep end. */
  money: ['#6D4BFF', '#1D4ED8'] as Pair,
};
const gradLight: typeof gradDark = {
  action: ['#6A4DFF', '#3D5AFE'] as Pair,
  money: ['#5B3DF5', '#1D4ED8'] as Pair,
};
export const gradients = { dark: gradDark, light: gradLight } as const;
/** Gradients that follow the theme. Text colour for `action` is `color.onAccent`. */
export const grad = new Proxy({} as typeof gradDark, { get: (_, k: string) => (scheme() === 'light' ? gradLight : gradDark)[k as keyof typeof gradDark] });

/**
 * Vivid tiles: the big pressable cards on home, the shop, sign-up and the
 * owner's money. Same in both themes. White text on the second stop is at
 * least 4.9:1; `sun` takes dark text.
 */
export const vivid = {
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
    base: '#0A0D1C',
    blobs: [
      { tint: '#5B3DF5', x: 0.1, y: 0.06, r: 0.62, depth: 1.0, alpha: 0.55 },
      { tint: '#0EA5E9', x: 0.95, y: 0.2, r: 0.5, depth: 0.6, alpha: 0.42 },
      { tint: '#E0428F', x: 0.85, y: 0.78, r: 0.55, depth: 0.85, alpha: 0.32 },
      { tint: '#14B8A6', x: 0.05, y: 0.9, r: 0.5, depth: 0.45, alpha: 0.3 },
    ],
  },
  light: {
    base: '#F5F3FF',
    blobs: [
      { tint: '#C4B5FD', x: 0.08, y: 0.05, r: 0.62, depth: 1.0, alpha: 0.85 },
      { tint: '#FFC2A8', x: 0.98, y: 0.18, r: 0.52, depth: 0.6, alpha: 0.75 },
      { tint: '#A7F3D0', x: 0.88, y: 0.8, r: 0.56, depth: 0.85, alpha: 0.7 },
      { tint: '#93C5FD', x: 0.02, y: 0.88, r: 0.52, depth: 0.45, alpha: 0.65 },
    ],
  },
} as const;

/**
 * Kit colours a player can pick. Drawn from Dhaka's rickshaw art: loud, warm,
 * hand-painted. The chosen one lights your home screen and your player card.
 */
export const KITS = [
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
  floodlit: { name: 'Floodlit', from: '#2B2A6E', to: '#090B1A', ink: '#FFFFFF', min: 0 },
} as const;

/** Bangladesh flag, for the nationality mark on player cards and the phone field. */
export const flagBD = { green: '#006A4E', red: '#F42A41' } as const;

const mapDark = {
  land: '#121733',
  water: '#1B3A5E',
  park: '#16304A',
  airport: '#171D3D',
  road: '#283062',
  roadEdge: '#0A0D1C',
  /** 5.7:1 on land. */
  label: '#959BC7',
  /** You are here. */
  me: '#F5F6FF',
};

const mapLight: typeof mapDark = {
  land: '#ECEAF7',
  water: '#C6DDF6',
  park: '#D5F0E2',
  airport: '#E2E0EE',
  road: '#FFFFFF',
  roadEdge: '#D9D5EA',
  /** 4.9:1 on land. */
  label: '#5E5B78',
  me: '#15132B',
};

/** The neighbourhood map: indigo at night, lilac paper by day. Quiet so pins carry the information. */
export const mapColor = new Proxy({} as typeof mapDark, { get: (_, k: string) => (scheme() === 'light' ? mapLight : mapDark)[k as keyof typeof mapDark] });

/** Initials sit on these. Deep tints with light text at night, soft tints with ink text by day. */
export const avatarTint = (i: number) =>
  (scheme() === 'light' ? ['#E4DEFF', '#DCEBFF', '#FFE3D6', '#F8DDF0', '#D9F3EA', '#FFF0C9'] : ['#3A2F86', '#1E3F7A', '#6B3A2E', '#5E2D66', '#1F5566', '#5C4A1E']).at(i % 6)!;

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
