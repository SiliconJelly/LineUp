'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useSession } from '@/components/AuthProvider';
import { NavSearch } from '@/components/NavSearch';
import { LogOut } from 'lucide-react';

export function Header() {
  const { user, profile, logout } = useSession();
  const router = useRouter();

  async function handleSignOut() {
    await logout();
    router.push('/');
  }

  return (
    <header className="sticky top-0 z-100 bg-glass backdrop-blur-[16px] border-b border-glass-line">
      <div className="mx-auto max-w-[1200px] px-xl flex items-center justify-between h-16 gap-lg">
        <Link href="/" className="flex items-center gap-2.5 no-underline text-ink hover:no-underline shrink-0">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <text x="6" y="24" fontFamily="var(--font-display)" fontWeight="700" fontSize="22" fill="var(--on-accent)">L</text>
          </svg>
          <span className="font-body font-bold text-xl tracking-tight">LineUp</span>
        </Link>
        <NavSearch />
        <nav className="flex items-center gap-lg">
          <Link href="/#turfs" className="text-dim font-medium text-[0.9375rem] no-underline hover:text-ink hover:no-underline transition-colors hidden sm:inline">
            Turfs
          </Link>
          {user ? (
            <div className="flex items-center gap-md">
              <Link href="/bookings" className="text-dim font-medium text-[0.9375rem] no-underline hover:text-ink hover:no-underline transition-colors hidden sm:inline">
                My bookings
              </Link>
              <span className="text-sm text-dim hidden sm:inline">
                {profile?.name ?? user.email ?? user.phone ?? 'Player'}
              </span>
              <button
                onClick={handleSignOut}
                className="flex items-center gap-xs text-sm text-dim hover:text-ink transition-colors cursor-pointer"
                title="Sign out"
              >
                <LogOut size={16} />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          ) : (
            <Button size="sm" asChild>
              <Link href="/auth/signin">Sign in</Link>
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}
