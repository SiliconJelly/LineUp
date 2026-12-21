'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSession } from '@/components/AuthProvider';
import { submitOnboarding } from '@/lib/auth';
import { toast } from 'sonner';
import { asset } from '@/lib/utils';

const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'];
const AREAS = ['Gulshan', 'Banani', 'Dhanmondi', 'Uttara', 'Mirpur', 'Bashundhara', 'Mohammadpur', 'Motijheel'];

export default function Onboarding() {
  const router = useRouter();
  const { loading, user, profile, token, setProfile } = useSession();
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [position, setPosition] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace('/auth/signin'); return; }
    if (profile) { router.replace('/'); return; }
  }, [loading, user, profile, router]);

  if (loading || !user) return null;
  if (profile) return null;

  async function handleSubmit() {
    if (!token) return;
    setError('');
    setBusy(true);
    try {
      await submitOnboarding(token, {
        role: 'player',
        name: name.trim(),
        area: area || null,
        position: position || null,
      });
      // Re-fetch profile by reloading — the AuthProvider picks it up
      const { fetchMe } = await import('@/lib/auth');
      const me = await fetchMe(token);
      if (me.profile) setProfile(me.profile);
      toast.success('Welcome to LineUp!');
      router.push('/');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative h-dvh flex items-center justify-center px-lg">
      <div className="absolute top-0 left-0 w-full flex h-16 items-center px-xl max-w-[1200px] mx-auto right-0 z-10">
        <Link href="/" className="inline-flex items-center gap-xs text-dim hover:text-ink text-sm transition-colors">
          <Home size={16} /> Home
        </Link>
      </div>
      <div className="w-full max-w-[420px] bg-surface border border-line rounded-card px-xl py-lg">
        <div className="flex justify-center mb-sm">
          <img src={asset('/icon.png')} alt="LineUp" width={40} height={40} className="rounded-lg" />
        </div>
        <h1 className="text-xl font-semibold leading-tight text-center">Set up your profile</h1>
        <p className="text-dim text-center text-sm mb-md">
          Tell us a bit about yourself to get started.
        </p>

        {error && (
          <div className="bg-live-soft text-live text-sm rounded-md p-sm mb-md">{error}</div>
        )}

        <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }} className="flex flex-col gap-md">
          <div>
            <label htmlFor="name" className="text-sm text-dim block mb-xs">Name *</label>
            <div className="flex items-center border border-line-strong rounded-md px-md h-11 bg-surface-alt">
              <Input
                id="name"
                type="text"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
                maxLength={60}
              />
            </div>
          </div>

          <div>
            <label htmlFor="area" className="text-sm text-dim block mb-xs">Area</label>
            <select
              id="area"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className="w-full border border-line-strong rounded-md px-md h-11 bg-surface-alt text-ink font-body text-[0.9375rem] outline-none appearance-none cursor-pointer"
            >
              <option value="">Select your area</option>
              {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>

          <div>
            <label className="text-sm text-dim block mb-xs">Position</label>
            <div className="flex flex-wrap gap-xs">
              {POSITIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPosition(position === p ? '' : p)}
                  className={`px-sm py-xs rounded-pill text-sm font-medium border transition-colors cursor-pointer ${
                    position === p
                      ? 'bg-accent text-on-accent border-accent'
                      : 'border-line-strong text-dim hover:border-accent hover:text-accent'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? 'Saving...' : 'Start playing'}
          </Button>
        </form>
      </div>
    </main>
  );
}
