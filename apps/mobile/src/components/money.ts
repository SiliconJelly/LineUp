import type { PayMethod } from '@/data/types';

import type { IconName } from './ui';

export const methodIcon: Record<PayMethod, IconName> = {
  bKash: 'cellphone',
  Nagad: 'cellphone-wireless',
  Rocket: 'rocket-launch-outline',
  Card: 'credit-card-outline',
  Bank: 'bank-outline',
  'Bangla QR': 'qrcode',
  'LineUp wallet': 'wallet-outline',
  Cash: 'cash',
};

/** How a wallet payment shows up on the turf's books. */
export const asPayMethod = (m: import('@/data/types').WalletMethod): PayMethod => (m === 'Wallet' ? 'LineUp wallet' : m);
