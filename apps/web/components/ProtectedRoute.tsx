'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from './AuthProvider';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { loading, user, profile } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace('/auth/signin'); return; }
    if (!profile) { router.replace('/auth/onboarding'); return; }
  }, [loading, user, profile, router]);

  if (loading) return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (!user || !profile) return null;

  return <>{children}</>;
}
