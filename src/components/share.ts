import { Share } from 'react-native';

import { joinUrl } from '@/data/business';

/** Opens the share sheet with the turf's sign-up link. */
export async function shareJoinLink(turfId: string, turfName: string, onFail: (msg: string) => void) {
  try {
    await Share.share({ message: `Join ${turfName} on LineUp and pay your membership online: https://${joinUrl(turfId)}` });
  } catch {
    onFail(`Sharing isn’t available here. The link is ${joinUrl(turfId)}`);
  }
}
