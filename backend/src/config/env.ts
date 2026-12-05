/**
 * All environment access in one place, so the rest of the server reads typed
 * config instead of poking at process.env. Nothing here throws at import time —
 * a missing value disables the feature that needs it (demo mode), which keeps
 * the server bootable in development.
 */

const str = (k: string, fallback = '') => process.env[k] ?? fallback;

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  /** Request logs: info (default), warn, error, or silent. Scripts that run the server in-process use error. */
  logLevel: str('LOG_LEVEL', 'info'),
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
    /** The project's public signing keys; defaults to <url>/auth/v1/.well-known/jwks.json. */
    jwksUrl: str('SUPABASE_JWKS_URL'),
  },

  /** Where this server is publicly reachable, for the gateway's return and IPN URLs. */
  publicUrl: str('PUBLIC_URL').replace(/\/$/, ''),

  /** SSLCommerz, the payment gateway (src/lib/sslcommerz.ts). Empty = test mode outside production. */
  sslcommerz: {
    storeId: str('SSLCOMMERZ_STORE_ID'),
    storePassword: str('SSLCOMMERZ_STORE_PASSWORD'),
    /** "false" for live payments; anything else uses the sandbox. */
    sandbox: str('SSLCOMMERZ_SANDBOX') !== 'false',
  },

  /**
   * bKash's own tokenized checkout (src/lib/bkash.ts), straight to the bKash
   * app. Empty = test mode outside production.
   */
  bkash: {
    appKey: str('BKASH_APP_KEY'),
    appSecret: str('BKASH_APP_SECRET'),
    username: str('BKASH_USERNAME'),
    password: str('BKASH_PASSWORD'),
    /** The tokenized checkout's base URL; bKash gives the live one at onboarding. */
    baseUrl: str('BKASH_BASE_URL', 'https://tokenized.sandbox.bka.sh/v2/tokenized-checkout').replace(/\/$/, ''),
  },

  banglaQr: {
    /**
     * Shared secret the Bangla QR acquirer (or our adapter in front of it)
     * signs its payment notifications with. Empty = QR payments only settle
     * through the development switch.
     */
    webhookSecret: str('BANGLA_QR_WEBHOOK_SECRET'),
    /** Bangla QR network id from the acquirer's merchant onboarding. Placeholder until then. */
    network: str('BANGLA_QR_NETWORK', 'BD.LINEUP.TEST'),
    /** The merchant account drinks-machine QRs pay into. */
    vendAccount: str('BANGLA_QR_MERCHANT_ACCOUNT', 'LINEUP-VEND'),
  },

  /** Development only: lets POST /api/iot/dev-settle pretend the bank confirmed a vend. */
  devSettle: str('LINEUP_DEV_SETTLE') === '1',

  /** SMTP mail (src/lib/mail.ts). Empty = mail disabled (Supabase's built-in mailer). */
  smtp: {
    host: str('SMTP_HOST'),
    port: Number(str('SMTP_PORT', '587')),
    user: str('SMTP_USER'),
    pass: str('SMTP_PASS'),
    from: str('SMTP_FROM', 'LineUp <noreply@lineup.app>'),
  },

  /** Cloudflare Turnstile secret for the web app's sign-in forms. Empty = skip verification. */
  turnstileSecret: str('TURNSTILE_SECRET_KEY'),

  /** Expo Push API access token, needed only with enhanced push security (expo.dev → project → credentials). */
  expoPushToken: str('EXPO_PUSH_ACCESS_TOKEN'),

  /** What a scheduler sends (Bearer <this>) to run /api/jobs/*. Empty = jobs can't be run over HTTP. */
  cronSecret: str('CRON_SECRET'),
} as const;

export const isProd = () => env.nodeEnv === 'production';

/** True when the server has a database to read and write. */
export const hasDatabase = () => !!(env.supabase.url && env.supabase.publishableKey);
