'use client';

import { useEffect, useState } from 'react';

import { createLineupClient, getSession } from '@lineup/sdk';
import { palettes } from '@lineup/theme';

// The signed-in session as the SDK reports it (Supabase's), inferred so it
// doesn't collide with the domain `Session` the SDK also re-exports.
type AuthSession = Awaited<ReturnType<typeof getSession>>;

/**
 * The Day-1 web scaffold: one authed page that proves the shared layers are
 * reusable. It builds the client from @lineup/sdk, reads the session, and
 * styles itself from the @lineup/theme Floodlit palette — the same packages
 * the mobile app uses. No features; the web surface is built after the mobile
 * sprint (docs/ROADMAP.md).
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const client = url && key ? createLineupClient(url, key) : null;

const t = palettes.dark;

export default function Home() {
  const [session, setSession] = useState<AuthSession>(null);
  const [ready, setReady] = useState(!client);

  useEffect(() => {
    if (!client) return;
    let live = true;
    getSession(client).then((s) => {
      if (!live) return;
      setSession(s);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <main
      style={{
        minHeight: '100vh',
        background: t.bg,
        color: t.ink,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: 48,
      }}
    >
      <span style={{ color: t.accent, fontWeight: 700, letterSpacing: 1 }}>LINEUP</span>
      <h1 style={{ margin: 0, fontSize: 40 }}>Football at Dhaka&rsquo;s turfs</h1>
      <p style={{ color: t.inkDim, margin: 0 }}>
        {!client
          ? 'Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to connect to the backend.'
          : !ready
            ? 'Checking sign-in…'
            : session
              ? `Signed in as ${session.user.email ?? session.user.phone ?? session.user.id}`
              : 'Not signed in.'}
      </p>
      <small style={{ color: t.inkFaint }}>
        Scaffold only &mdash; shares @lineup/sdk and @lineup/theme with the mobile app.
      </small>
    </main>
  );
}
