import { gradients, mapPalettes, palettes, type Palette } from '@lineup/theme';

import { scheme } from './scheme';

/**
 * The app's view of the Floodlit tokens. Every platform-neutral value lives in
 * `@lineup/theme` and is re-exported here unchanged; this file adds the
 * scheme-aware accessors that pick dark or light at read time over this app's
 * `scheme()` (src/theme/scheme.ts), so `color.ink`, `grad.action`,
 * `mapColor.land` and `avatarTint(i)` are always right for the live theme.
 */
export * from '@lineup/theme';

/**
 * The active palette. Reads go to dark or light depending on the scheme the
 * app is running in (src/theme/scheme.ts), so `color.ink` is always right.
 */
export const color = new Proxy({} as Palette, { get: (_, k: string) => (scheme() === 'light' ? palettes.light : palettes.dark)[k as keyof Palette] });

/** Gradients that follow the theme. Text on `action` is `color.onAction`; on `money`, white. */
export const grad = new Proxy({} as typeof gradients.dark, { get: (_, k: string) => (scheme() === 'light' ? gradients.light : gradients.dark)[k as keyof typeof gradients.dark] });

/** The neighbourhood map: black at night, chalk paper by day. Quiet so pins carry the information. */
export const mapColor = new Proxy({} as typeof mapPalettes.dark, { get: (_, k: string) => (scheme() === 'light' ? mapPalettes.light : mapPalettes.dark)[k as keyof typeof mapPalettes.dark] });

/** Initials sit on these. Deep tints with light text at night, soft tints with ink text by day. */
export const avatarTint = (i: number) =>
  (scheme() === 'light' ? ['#E6F5C8', '#DCEBFF', '#FFE3D6', '#F8DDF0', '#D9F3EA', '#FFF0C9'] : ['#34451A', '#1E3F7A', '#6B3A2E', '#5E2D66', '#1F5566', '#5C4A1E']).at(i % 6)!;
