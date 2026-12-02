/**
 * Floodlit design tokens for the web, ported from apps/mobile/src/theme/floodlit.ts.
 * CSS custom properties are set in globals.css; this file exports JS constants
 * for use in components that need them at build time.
 */

export const palettes = {
  dark: {
    bg: '#0B0D0C',
    surface: '#161A18',
    surfaceAlt: '#212622',
    glass: 'rgba(22, 26, 24, 0.78)',
    glassLine: 'rgba(255, 255, 255, 0.09)',
    ink: '#F4F7F2',
    inkDim: '#BAC3B8',
    inkFaint: '#8C968A',
    line: 'rgba(244, 247, 242, 0.09)',
    lineStrong: 'rgba(244, 247, 242, 0.22)',
    accent: '#C6F432',
    onAccent: '#0B0D0C',
    accentSoft: 'rgba(198, 244, 50, 0.14)',
    onAction: '#0B0D0C',
    go: '#4ADE9A',
    goSoft: 'rgba(74, 222, 154, 0.14)',
    live: '#FF5C6C',
    liveSoft: 'rgba(255, 92, 108, 0.16)',
    warn: '#FFB547',
    warnSoft: 'rgba(255, 181, 71, 0.15)',
    scrim: 'rgba(3, 4, 3, 0.74)',
  },
  light: {
    bg: '#F4F6EF',
    surface: '#FFFFFF',
    surfaceAlt: '#E9EDE2',
    glass: 'rgba(255, 255, 255, 0.8)',
    glassLine: 'rgba(14, 17, 12, 0.08)',
    ink: '#0E110C',
    inkDim: '#454C40',
    inkFaint: '#5F6759',
    line: 'rgba(14, 17, 12, 0.09)',
    lineStrong: 'rgba(14, 17, 12, 0.2)',
    accent: '#3F6B00',
    onAccent: '#FFFFFF',
    accentSoft: 'rgba(110, 170, 0, 0.13)',
    onAction: '#0B0D0C',
    go: '#0B7A4B',
    goSoft: 'rgba(11, 122, 75, 0.11)',
    live: '#D7263D',
    liveSoft: '#FDE8EB',
    warn: '#9A5006',
    warnSoft: '#FFF1DE',
    scrim: 'rgba(14, 17, 12, 0.42)',
  },
} as const;

export const gradients = {
  dark: { action: ['#DBFF5C', '#A8E01F'] },
  light: { action: ['#D4FA4A', '#A3D91A'] },
} as const;

export const vivid = {
  volt: { from: '#DBFF5C', to: '#9BD21A', ink: '#0B0D0C' },
  carbon: { from: '#2E3530', to: '#0B0D0C', ink: '#FFFFFF' },
  turf: { from: '#4ADE80', to: '#15803D', ink: '#FFFFFF' },
  ocean: { from: '#3B82F6', to: '#1D4ED8', ink: '#FFFFFF' },
} as const;
