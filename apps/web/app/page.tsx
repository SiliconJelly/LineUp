import { Suspense } from 'react';
import { getTurfs, getSlots, nightKey } from '@/lib/api';
import type { Turf } from '@/lib/types';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { FilteredTurfGrid } from '@/components/FilterBar';
import { TurfGridSkeleton } from '@/components/TurfCardSkeleton';
import { Button } from '@/components/ui/button';
import { HeroCanvas } from '@/components/HeroCanvas';
import { HeroSearch } from '@/components/HeroSearch';
import Link from 'next/link';

function structuredData(turfs: Turf[]) {
  return turfs.map((t) => ({
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `#turf-${t.id}`,
    name: t.name,
    address: { '@type': 'PostalAddress', addressLocality: t.area, addressRegion: 'Dhaka', addressCountry: 'BD', streetAddress: t.address },
    geo: { '@type': 'GeoCoordinates', latitude: t.lat, longitude: t.lng },
    ...(t.rating > 0 && { aggregateRating: { '@type': 'AggregateRating', ratingValue: t.rating, bestRating: 5 } }),
    priceRange: `৳${t.price_per_hour}/hr`,
    sport: 'Football',
  }));
}

async function TurfSection() {
  const { turfs, slots } = await (async () => {
    try {
      const tonight = nightKey();
      const [t, s] = await Promise.all([getTurfs(), getSlots(tonight)]);
      return { turfs: t, slots: s };
    } catch {
      return { turfs: [] as Awaited<ReturnType<typeof getTurfs>>, slots: [] as Awaited<ReturnType<typeof getSlots>> };
    }
  })();

  return (
    <>
      {/* Stats strip */}
      {turfs.length > 0 && (
        <section className="border-y border-line py-2xl">
          <div className="mx-auto max-w-[1200px] px-xl flex justify-center gap-3xl max-md:gap-2xl">
            <div className="flex flex-col items-center gap-0.5">
              <span className="font-display font-bold text-[2.5rem] leading-none text-accent max-md:text-[2rem]">{turfs.length}</span>
              <span className="text-[0.8125rem] text-faint">Turfs</span>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="font-display font-bold text-[2.5rem] leading-none text-accent max-md:text-[2rem]">
                {slots.filter((s) => !s.taken).length}
              </span>
              <span className="text-[0.8125rem] text-faint">Free slots tonight</span>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <span className="font-display font-bold text-[2.5rem] leading-none text-accent max-md:text-[2rem]">
                {new Set(turfs.map((t) => t.area)).size}
              </span>
              <span className="text-[0.8125rem] text-faint">Neighbourhoods</span>
            </div>
          </div>
        </section>
      )}

      {/* Turf list */}
      <section id="turfs" className="py-3xl">
        <div className="mx-auto max-w-[1200px] px-xl">
          <div className="flex flex-col gap-sm mb-2xl">
            <h2 className="text-[2rem] font-semibold leading-tight max-md:text-2xl">Tonight&rsquo;s turfs</h2>
            <p className="text-dim">Slots update every minute. Pick a turf to see all hours.</p>
          </div>
          {turfs.length === 0 ? (
            <div className="text-center py-3xl flex flex-col gap-md items-center">
              <p className="text-xl font-semibold leading-snug">No turfs yet</p>
              <p className="text-dim">
                Connect the backend at <code className="text-sm px-2 py-0.5 rounded-md bg-surface-alt">NEXT_PUBLIC_API_BASE</code> to see turfs here.
              </p>
            </div>
          ) : (
            <FilteredTurfGrid turfs={turfs} slots={slots} />
          )}
        </div>
      </section>

      {turfs.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(turfs)) }}
        />
      )}
    </>
  );
}

function TurfSectionFallback() {
  return (
    <section id="turfs" className="py-3xl">
      <div className="mx-auto max-w-[1200px] px-xl">
        <div className="flex flex-col gap-sm mb-2xl">
          <h2 className="text-[2rem] font-semibold leading-tight max-md:text-2xl">Tonight&rsquo;s turfs</h2>
          <p className="text-dim">Loading…</p>
        </div>
        <TurfGridSkeleton />
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <>
      <Header />
      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden pt-12 pb-16 max-md:pt-8 max-md:pb-10">
          <HeroCanvas />
          <div className="mx-auto max-w-[1200px] px-xl flex items-center justify-between gap-2xl relative z-10 max-md:flex-col max-md:text-center max-md:items-center">
            <div className="max-w-[560px] flex flex-col gap-lg max-md:items-center">
              <span className="inline-flex items-center gap-sm px-md py-xs rounded-pill bg-accent-soft text-accent font-bold text-xs tracking-[0.15em] w-fit">LINEUP</span>
              <h1 className="font-display font-bold leading-[1.05] text-[clamp(2.5rem,6vw,4.5rem)]">
                Football at<br />Dhaka&rsquo;s turfs
              </h1>
              <p className="text-dim text-lg max-w-[440px] max-md:text-center">
                Find a turf, check tonight&rsquo;s slots, and book your game. All the turfs in Dhaka, one place.
              </p>
              <HeroSearch />
              <div className="flex items-center gap-lg text-sm text-faint max-md:justify-center">
                <Button variant="secondary" size="sm" asChild>
                  <Link href="/auth/signin">Sign in to book</Link>
                </Button>
                <span className="hidden sm:inline text-line-strong">|</span>
                <a href="#turfs" className="hidden sm:inline text-dim no-underline hover:text-ink transition-colors">Browse all turfs &darr;</a>
              </div>
            </div>
            {/* Animated football */}
            <div className="hero-football shrink-0 max-md:hidden" aria-hidden="true">
              <div className="hero-glow" />
              <div className="hero-ring hero-ring-1" />
              <div className="hero-ring hero-ring-2" />
              <div className="hero-ring hero-ring-3" />
              <div className="hero-ball">
                <svg viewBox="0 0 200 200" className="w-full h-full">
                  <defs>
                    <radialGradient id="hero-ball-light" cx="38%" cy="32%">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.25" />
                      <stop offset="50%" stopColor="var(--accent)" stopOpacity="0.06" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <circle cx="100" cy="100" r="85" fill="url(#hero-ball-light)" stroke="var(--accent)" strokeWidth="1" strokeOpacity="0.25" />
                  {/* Center pentagon */}
                  <polygon points="100,56 119,70 112,92 88,92 81,70" fill="var(--accent)" fillOpacity="0.15" stroke="var(--accent)" strokeWidth="1.2" strokeOpacity="0.5" />
                  {/* Upper-right panel */}
                  <polygon points="119,70 139,58 148,76 140,94 112,92" fill="var(--accent)" fillOpacity="0.06" stroke="var(--accent)" strokeWidth="0.8" strokeOpacity="0.2" />
                  {/* Upper-left panel */}
                  <polygon points="81,70 100,56 80,42 60,54 62,78" fill="var(--accent)" fillOpacity="0.06" stroke="var(--accent)" strokeWidth="0.8" strokeOpacity="0.2" />
                  {/* Lower-right panel */}
                  <polygon points="112,92 140,94 142,116 124,130 100,118" fill="var(--accent)" fillOpacity="0.04" stroke="var(--accent)" strokeWidth="0.8" strokeOpacity="0.15" />
                  {/* Lower-left panel */}
                  <polygon points="88,92 62,78 48,96 56,118 78,124" fill="var(--accent)" fillOpacity="0.04" stroke="var(--accent)" strokeWidth="0.8" strokeOpacity="0.15" />
                  {/* Bottom panel */}
                  <polygon points="100,118 124,130 116,150 84,150 78,124" fill="var(--accent)" fillOpacity="0.03" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.1" />
                  {/* Seam lines to edge */}
                  <line x1="100" y1="56" x2="100" y2="16" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.1" />
                  <line x1="139" y1="58" x2="162" y2="32" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  <line x1="148" y1="76" x2="180" y2="72" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  <line x1="142" y1="116" x2="174" y2="132" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  <line x1="124" y1="130" x2="142" y2="160" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.06" />
                  <line x1="116" y1="150" x2="122" y2="182" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.06" />
                  <line x1="84" y1="150" x2="78" y2="182" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.06" />
                  <line x1="78" y1="124" x2="52" y2="150" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.06" />
                  <line x1="56" y1="118" x2="26" y2="130" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  <line x1="48" y1="96" x2="18" y2="92" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  <line x1="60" y1="54" x2="34" y2="34" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  <line x1="80" y1="42" x2="68" y2="18" stroke="var(--accent)" strokeWidth="0.6" strokeOpacity="0.08" />
                  {/* Light spot */}
                  <circle cx="95" cy="72" r="4" fill="var(--accent)" fillOpacity="0.2" />
                </svg>
              </div>
            </div>
          </div>
          <div className="field-lines" />
        </section>

        <Suspense fallback={<TurfSectionFallback />}>
          <TurfSection />
        </Suspense>

        {/* CTA */}
        <section className="py-[80px]">
          <div className="mx-auto max-w-[1200px] px-xl flex flex-col items-center text-center gap-xl">
            <h2 className="font-display font-bold leading-[1.1] text-[2.5rem]">Ready to play?</h2>
            <p className="text-dim max-w-[480px]">
              Sign in to book a slot at any turf in Dhaka. Pick your time, pay, and show up.
            </p>
            <Button asChild>
              <Link href="/auth/signin">Get started</Link>
            </Button>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
