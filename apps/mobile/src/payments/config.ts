/**
 * Payment settings the app is allowed to see. There are no secrets here:
 * EPS credentials live only on the server, in the environment variables read
 * by src/server/eps.ts. See README, "Payments with EPS".
 */
export const paymentsConfig = {
  /**
   * Where the app reaches its payment API (src/app/api/payments/...). Empty
   * means the dev server in development, or the `origin` set on the
   * expo-router plugin in production builds.
   */
  apiBase: process.env.EXPO_PUBLIC_API_BASE ?? '',
  /** Bangla QR network id EPS assigns. Placeholder until merchant onboarding. */
  banglaQrNetwork: process.env.EXPO_PUBLIC_BANGLA_QR_NETWORK ?? 'BD.LINEUP.TEST',
};
