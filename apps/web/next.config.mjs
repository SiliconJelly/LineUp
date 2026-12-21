/**
 * GitHub Pages serves static files only, so `npm run build` with
 * STATIC_EXPORT=1 writes a static site to `out/`. PAGES_BASE_PATH is the
 * sub-path the site lives under (e.g. `/LineUp` on <owner>.github.io/LineUp;
 * empty on a custom domain). Without STATIC_EXPORT the build is unchanged.
 */
const staticExport = process.env.STATIC_EXPORT === '1';
const basePath = process.env.PAGES_BASE_PATH || '';

/** @type {import('next').NextConfig} */
const nextConfig = staticExport
  ? {
      output: 'export',
      basePath,
      trailingSlash: true,
      images: { unoptimized: true },
      env: { NEXT_PUBLIC_BASE_PATH: basePath },
    }
  : {};

export default nextConfig;
