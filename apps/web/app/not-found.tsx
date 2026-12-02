import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <>
      <Header />
      <main id="main" className="min-h-[70vh] flex items-center justify-center">
        <div className="flex flex-col items-center text-center gap-xl max-w-sm">
          <svg width="80" height="80" viewBox="0 0 80 80" fill="none" aria-hidden="true">
            <circle cx="40" cy="40" r="30" stroke="var(--ink-faint)" strokeWidth="2" fill="none" />
            <path d="M40 10a30 30 0 0 1 0 60" stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 4" fill="none" opacity="0.4" />
            <circle cx="40" cy="40" r="8" stroke="var(--ink-faint)" strokeWidth="1.5" fill="none" />
            <line x1="40" y1="10" x2="40" y2="32" stroke="var(--ink-faint)" strokeWidth="1" opacity="0.5" />
            <line x1="40" y1="48" x2="40" y2="70" stroke="var(--ink-faint)" strokeWidth="1" opacity="0.5" />
            <line x1="10" y1="40" x2="32" y2="40" stroke="var(--ink-faint)" strokeWidth="1" opacity="0.5" />
            <line x1="48" y1="40" x2="70" y2="40" stroke="var(--ink-faint)" strokeWidth="1" opacity="0.5" />
          </svg>
          <p className="font-display font-bold text-[6rem] text-accent leading-none">404</p>
          <h1 className="text-xl font-semibold leading-snug">Off the turf</h1>
          <p className="text-dim">
            That page doesn&rsquo;t exist. The ball went out of play.
          </p>
          <Button asChild>
            <Link href="/">Back to turfs</Link>
          </Button>
        </div>
      </main>
      <Footer />
    </>
  );
}
