import { useEffect } from 'react';
import { AppState } from 'react-native';

import { loadBook } from '@/booking/actions';
import { realtime } from '@/realtime';

import { supabase } from './client';
import { myUid } from './ids';
import { begin, e164, end, installBackend, refresh, useSync } from './sync';

// Before the first render, so no screen ever shows demo data in a live build.
installBackend();

/**
 * Follows the Supabase sign-in: loads the person's world when they sign in
 * (or open the app still signed in), clears it when they sign out, and
 * catches up when the app comes back to the foreground.
 */
export function BackendBridge() {
  useEffect(() => {
    if (!supabase) return;
    let current: string | null = null;
    const start = async (uid: string, phone: string, email?: string) => {
      if (current === uid) return;
      current = uid;
      realtime.disconnect();
      await begin(uid, phone, email);
      // Your games and bookings come from the server on every start, so they survive a restart.
      void loadBook();
      realtime.connect();
    };
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !user)) {
        current = null;
        realtime.disconnect();
        end();
      } else if (user && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) {
        // Supabase asks that no other auth call runs inside this callback.
        setTimeout(() => void start(user.id, user.phone ? e164(user.phone) : '', user.email), 0);
      }
    });
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active' && myUid()) {
        void refresh();
        void loadBook();
      }
    });
    // Never hold the splash screen for ever on a bad connection.
    const slow = setTimeout(() => useSync.setState((s) => (s.ready ? s : { ready: true, error: 'Still loading. Check your connection.' })), 10_000);
    return () => {
      data.subscription.unsubscribe();
      app.remove();
      clearTimeout(slow);
    };
  }, []);
  return null;
}
