'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useSession } from '@/components/AuthProvider';

export function BookCta({ turfName }: { turfName: string }) {
  const { user, profile } = useSession();

  if (user && profile) {
    return (
      <section className="bg-surface border border-line rounded-card p-2xl flex flex-col items-center text-center gap-lg mb-3xl">
        <h3 className="text-xl font-semibold leading-snug">Want to play?</h3>
        <p className="text-dim">Pick a free slot above to book at {turfName}.</p>
      </section>
    );
  }

  return (
    <section className="bg-surface border border-line rounded-card p-2xl flex flex-col items-center text-center gap-lg mb-3xl">
      <h3 className="text-xl font-semibold leading-snug">Want to play?</h3>
      <p className="text-dim">Sign in to book a slot at {turfName}.</p>
      <Button asChild>
        <Link href="/auth/signin">Sign in to book</Link>
      </Button>
    </section>
  );
}
