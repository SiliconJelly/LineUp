import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { useBook } from '@/booking/useBook';
import { useLineUp } from '@/store/useLineUp';

/**
 * A referral link: lineup.app/r/<username>. Remembers who sent it, so when
 * you pick your username you both become friends and it counts towards their
 * 10-friend bonus. Then on to sign-in, or home if you're already in.
 */
export default function Referral() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const signedIn = useLineUp((s) => !!s.session);
  const setPending = useBook((s) => s.setPending);
  useEffect(() => {
    if (username) setPending({ referredBy: username.toLowerCase() });
  }, [username, setPending]);
  return <Redirect href={signedIn ? '/' : '/welcome'} />;
}
