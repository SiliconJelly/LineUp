'use client';

import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-xl">
      <div className="flex flex-col items-center text-center gap-xl max-w-md">
        <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="32" r="24" stroke="var(--live)" strokeWidth="2" fill="var(--live-soft)" />
          <path d="M24 24l16 16M40 24L24 40" stroke="var(--live)" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="text-dim">{error.message || 'An unexpected error occurred.'}</p>
        <Button onClick={reset}>Try again</Button>
      </div>
    </div>
  );
}
