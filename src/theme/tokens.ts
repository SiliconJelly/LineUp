/**
 * Turfy design tokens: "Floodlit".
 *
 * Dhaka plays its football at night, on rooftops and in cages under
 * floodlights. The app is that scene: a deep turf-green night, chalk-white
 * lines, and floodlight gold for the one thing to do next. Each player picks a
 * kit colour that lights their own home screen and player card. See DESIGN.md.
 */

export const color = {
  /** App background: turf at night. */
  bg: '#0B1A14',
  /** Cards and sheets. */
  surface: '#12261D',
  /** Inputs, pressed rows, segmented tracks. */
  surfaceAlt: '#1B3529',

  /** Primary text: pitch-line chalk. 15:1 on bg. */
  ink: '#F2F5EE',
  /** Secondary text. 8.6:1 on bg. */
  inkDim: '#B4C2B8',
  /** Captions and placeholders. 5.6:1 on bg, 4.9:1 on surface. */
  inkFaint: '#8A9C90',
  line: 'rgba(242, 245, 238, 0.09)',
  lineStrong: 'rgba(242, 245, 238, 0.2)',

  /** Floodlight gold: the one action colour. Dark text on it, 11:1. */
  accent: '#FFC93C',
  onAccent: '#0B1A14',
  accentSoft: 'rgba(255, 201, 60, 0.14)',

  /** Turf green: open spots, money in, success. */
  go: '#3DDC8A',
  goSoft: 'rgba(61, 220, 138, 0.14)',

  /** Bangladesh red, lifted for the dark: live and destructive. */
  live: '#FF4D5E',
  liveSoft: 'rgba(255, 77, 94, 0.16)',
  /** Payment due soon. */
  warn: '#FF9A3D',
  warnSoft: 'rgba(255, 154, 61, 0.15)',
  yellowCard: '#F5C518',

  win: '#3DDC8A',
  draw: '#8A9C90',
  loss: '#FF4D5E',

  /** The scoreboard: a step darker than the app. */
  board: '#06100C',
  boardRaised: '#132A20',
  onBoard: '#FFFFFF',
  onBoardDim: '#A3B4A8',
  boardLine: 'rgba(255, 255, 255, 0.12)',
  /** Floodlight, on the scoreboard (clock, winner). */
  flood: '#FFC93C',

  /** Behind sheets and dialogs. */
  scrim: 'rgba(2, 8, 5, 0.72)',
} as const;

/**
 * Kit colours a player can pick. Drawn from Dhaka's rickshaw art: loud, warm,
 * hand-painted. The chosen one lights your home screen and your player card.
 */
export const KITS = [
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
  /** Floodlit: in-form players. Night green with their kit glowing through. */
  floodlit: { name: 'Floodlit', from: '#1C3B2E', to: '#06100C', ink: '#FFFFFF', min: 0 },
} as const;

/** Bangladesh flag, for the nationality mark on player cards. */
export const flagBD = { green: '#006A4E', red: '#F42A41' } as const;

/** The neighbourhood map, at night. Quiet so pins carry the information. */
export const mapColor = {
  land: '#0F2219',
  water: '#163B4C',
  park: '#143524',
  airport: '#132A20',
  road: '#2A4838',
  roadEdge: '#0B1A14',
  /** 5.6:1 on land. */
  label: '#8FA597',
  /** You are here. */
  me: '#F2F5EE',
} as const;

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
  hero: 64,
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
  sm: 8,
  md: 12,
  card: 20,
  sheet: 28,
  pill: 999,
} as const;

/** Motion tokens (ms). Enter decelerates, exit is faster and accelerates. */
export const motion = {
  press: 120,
  enter: 260,
  exit: 180,
  launch: 720,
} as const;
