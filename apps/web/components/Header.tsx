'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useSession } from '@/components/AuthProvider';
import { NavSearch } from '@/components/NavSearch';
import { LogOut } from 'lucide-react';
import { asset } from '@/lib/utils';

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
          <img src={asset('/icon.png')} alt="" width={32} height={32} className="rounded-lg" aria-hidden="true" />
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
