import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** The backend's Express server listens here in development (backend: npm run dev). */
const DEV_API_PORT = 8080;

/**
 * In development with no EXPO_PUBLIC_API_BASE, the backend runs on the same
 * computer as the Expo dev server, so reuse that host with the API's port.
 * Works on a phone over the LAN, not just on a simulator.
 */
function devApiBase(): string {
  if (!__DEV__) return '';
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:${DEV_API_PORT}`;
  }
  // hostUri is the dev server's address, e.g. "192.168.1.5:8081"; take the host part.
  const hostUri = Constants.expoConfig?.hostUri ?? '';
  const host = hostUri.replace(/^[a-z]+:\/\//i, '').split('/')[0].replace(/:\d+$/, '');
  return host ? `http://${host}:${DEV_API_PORT}` : '';
}

/**
 * Payment settings the app is allowed to see. There are no secrets here: SSLCommerz
 * credentials and machine keys live only on the backend server (backend/src).
 */
export const paymentsConfig = {
  /**
   * Where the app reaches the backend API (payments and the drinks machine,
   * /api/payments/... and /api/iot/...). Set EXPO_PUBLIC_API_BASE for builds;
   * in development it defaults to the backend on the dev server's computer.
   */
  apiBase: (process.env.EXPO_PUBLIC_API_BASE || devApiBase()).replace(/\/$/, ''),
  /** Bangla QR network id the acquirer assigns. Placeholder until merchant onboarding. */
  banglaQrNetwork: process.env.EXPO_PUBLIC_BANGLA_QR_NETWORK ?? 'BD.LINEUP.TEST',
};
