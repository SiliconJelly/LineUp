/**
 * Which palette is live. The root layout sets it from the setting in
 * Settings (System, Dark or Light) before anything renders, and remounts the
 * screens when it changes, so every style and token read picks up the new one.
 */
export type ThemePref = 'system' | 'dark' | 'light';

let active: 'dark' | 'light' = 'dark';

export const scheme = () => active;
export const setScheme = (s: 'dark' | 'light') => {
  active = s;
};

/**
 * Styles that follow the theme. Wrap a style sheet (or any object built from
 * tokens) and it's built once per theme, on first use.
 */
export function themed<T extends object>(build: () => T): T {
  const cache: Partial<Record<'dark' | 'light', T>> = {};
  return new Proxy({} as T, {
    get: (_, key) => {
      const s = active;
      const sheet = (cache[s] ??= build());
      return sheet[key as keyof T];
    },
  });
}

/** Where to put you back after the screens remount for a new theme. */
let restore: string | null = null;
export const rememberPlace = (path: string) => {
  restore = path;
};
export const takePlace = () => {
  const p = restore;
  restore = null;
  return p;
};
