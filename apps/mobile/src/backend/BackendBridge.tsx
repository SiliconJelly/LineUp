import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getExpoPushToken } from '@/iot/notify';
import { realtime } from '@/realtime';

import { api } from './api';
import { supabase } from './client';
import { myUid } from './ids';
import { useSync } from './status';
import { begin, e164, end, installBackend, retryNow } from './sync';

// Before the first render, so no screen ever shows demo data in a live build.
installBackend();

async function registerPush() {
  try {
    const info = await getExpoPushToken();
    if (info) await api('/api/identity/push-token', { body: info });
  } catch {
    // Push registration is best-effort.
  }
}

/**
 * Follows the Supabase sign-in: loads the person's world when they sign in
 * (or open the app still signed in), clears it when they sign out, and
 * catches up when the app comes back to the foreground.
 */
export function BackendBridge() {
  useEffect(() => {
    if (!supabase) return;
    let current: string | null = null;
    const start = async (uid: string, who: { phone: string; email?: string }) => {
      if (current === uid) return;
      current = uid;
      realtime.disconnect();
      await begin(uid, who);
      realtime.connect();
      // Register push token after sign-in (fire-and-forget).
      void registerPush();
    };
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !user)) {
        current = null;
        realtime.disconnect();
        end();
      } else if (user && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) {
        // Supabase asks that no other auth call runs inside this callback.
        // Email, Google and Apple sign-ins have no phone until one is linked.
        setTimeout(() => void start(user.id, { phone: e164(user.phone), email: user.email || undefined }), 0);
      }
    });
    const app = AppState.addEventListener('change', (s) => {
      // Back in the app: catch up (or, if the last load failed, try it again now).
      if (s === 'active' && myUid()) void retryNow();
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
