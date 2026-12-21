import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A path under `public/` or a plain `<a>` href, prefixed with the site's base
 *  path (set for a GitHub Pages sub-path). `<Link>` and `router` add it themselves. */
export function asset(path: string): string {
  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}${path}`;
}
