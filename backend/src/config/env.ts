/**
 * All environment access in one place, so the rest of the server reads typed
 * config instead of poking at process.env. Nothing here throws at import time —
 * a missing value disables the feature that needs it (demo mode), which keeps
 * the server bootable in development.
 */

const str = (k: string, fallback = '') => process.env[k] ?? fallback;

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  /** Port the HTTP server listens on. */
  port: Number(str('PORT', '8080')),
  /** Comma-separated allowed origins for CORS; empty = reflect any (dev). */
  corsOrigins: str('CORS_ORIGINS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  supabase: {
    url: str('SUPABASE_URL') || str('EXPO_PUBLIC_SUPABASE_URL'),
    // Public, RLS-protected key — used with the caller's JWT so their own
    // permissions apply.
    publishableKey: str('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY') || str('SUPABASE_PUBLISHABLE_KEY'),
    // Secret key — bypasses RLS. Server only; used to settle confirmed payments.
    secretKey: str('SUPABASE_SECRET_KEY'),
  },

  banglaQr: {
    /** Bangla QR network id from EPS merchant onboarding. Placeholder until then. */
    network: str('BANGLA_QR_NETWORK', 'BD.LINEUP.TEST'),
    /** The merchant account drinks-machine QRs pay into. */
    vendAccount: str('BANGLA_QR_MERCHANT_ACCOUNT', 'LINEUP-VEND'),
  },

  /** Development only: lets POST /api/iot/dev-settle pretend the bank confirmed a vend. */
  devSettle: str('LINEUP_DEV_SETTLE') === '1',
} as const;

export const isProd = () => env.nodeEnv === 'production';

/** True when the server has a database to read and write. */
export const hasDatabase = () => !!(env.supabase.url && env.supabase.publishableKey);
