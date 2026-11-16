import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

import type { PayMethod, WalletApp } from '@/data/types';

/**
 * The wallet apps a player can pay a machine's Bangla QR with, and how LineUp
 * opens them. Paying is always the same: the wallet's own scanner reads the
 * QR on the machine's screen, and the player confirms with their PIN inside
 * the wallet. LineUp never sees the PIN or the account.
 *
 * Opening the scanner directly needs a link the wallet publishes for partners
 * (bKash gives merchants one on onboarding). Put it in EXPO_PUBLIC_BKASH_SCAN_URL
 * and the others; until then LineUp opens the app itself, one tap from its
 * scanner. Android opens apps by package (listed for package visibility by
 * plugins/with-wallet-apps.js); iOS uses the scan link if there is one, or the
 * App Store page, which shows Open when the app is installed.
 */
export interface Wallet {
  id: WalletApp;
  name: string;
  /** What the server records the payment as. */
  method: PayMethod;
  /** Brand colour for its chip, and the text colour on it. */
  tint: string;
  ink: string;
  android?: string;
  iosAppId?: string;
  scanUrl?: string;
}

export const WALLETS: Record<WalletApp, Wallet> = {
  bkash: {
    id: 'bkash',
    name: 'bKash',
    method: 'bKash',
    tint: '#E2136E',
    ink: '#FFFFFF',
    android: 'com.bKash.customerapp',
    iosAppId: '1351183172',
    scanUrl: process.env.EXPO_PUBLIC_BKASH_SCAN_URL || undefined,
  },
  nagad: {
    id: 'nagad',
    name: 'Nagad',
    method: 'Nagad',
    tint: '#F6921E',
    ink: '#1A0E00',
    android: 'com.konasl.nagad',
    iosAppId: '1471844924',
    scanUrl: process.env.EXPO_PUBLIC_NAGAD_SCAN_URL || undefined,
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket',
    method: 'Rocket',
    tint: '#8C3494',
    ink: '#FFFFFF',
    android: 'com.dbbl.mbs.apps.main',
    scanUrl: process.env.EXPO_PUBLIC_ROCKET_SCAN_URL || undefined,
  },
  bank: {
    id: 'bank',
    name: 'Bank app',
    method: 'Bangla QR',
    tint: '#1D4ED8',
    ink: '#FFFFFF',
  },
};

export const WALLET_ORDER: WalletApp[] = ['bkash', 'nagad', 'rocket', 'bank'];

/** How far LineUp got the player towards scanning. */
export type Opened = 'scanner' | 'app' | 'store' | 'none';

/**
 * Opens the wallet so the player can scan the machine's QR. Tries the
 * scanner link, then the app, then its store page.
 */
export async function openWallet(id: WalletApp): Promise<Opened> {
  const w = WALLETS[id];
  if (Platform.OS === 'web') return 'none';
  if (w.scanUrl) {
    try {
      await Linking.openURL(w.scanUrl);
      return 'scanner';
    } catch {
      // Not installed, or the link changed: fall through.
    }
  }
  if (Platform.OS === 'android' && w.android) {
    try {
      await IntentLauncher.openApplication(w.android);
      return 'app';
    } catch {
      try {
        await Linking.openURL(`market://details?id=${w.android}`);
        return 'store';
      } catch {
        await Linking.openURL(`https://play.google.com/store/apps/details?id=${w.android}`).catch(() => {});
        return 'store';
      }
    }
  }
  if (Platform.OS === 'ios' && w.iosAppId) {
    try {
      await Linking.openURL(`itms-apps://apps.apple.com/app/id${w.iosAppId}`);
      return 'store';
    } catch {
      return 'none';
    }
  }
  return 'none';
}

/** One line under the pay button, saying what happens next. */
export function handoffCopy(id: WalletApp): string {
  const w = WALLETS[id];
  if (id === 'bank') return 'Open your bank app, scan the QR on the machine’s screen and pay. Then come back here.';
  if (Platform.OS === 'web') return `On your phone, ${w.name} opens here. Scan the QR on the machine’s screen and pay.`;
  return w.scanUrl
    ? `${w.name} opens on its scanner. Point it at the machine’s screen, pay, and you’re back here.`
    : `${w.name} opens. Tap Scan QR, point it at the machine’s screen and pay. Then come back here.`;
}
