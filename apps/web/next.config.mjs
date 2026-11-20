/** @type {import('next').NextConfig} */
const nextConfig = {
  // The workspace packages ship TypeScript source; Next compiles them here,
  // the same way Metro does for the mobile app.
  transpilePackages: ['@lineup/sdk', '@lineup/shared', '@lineup/theme'],
};

export default nextConfig;
