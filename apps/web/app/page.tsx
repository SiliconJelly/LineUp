import { Suspense } from 'react';
import { getTurfs, getSlots, nightKey } from '@/lib/api';
import type { Turf } from '@/lib/types';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { FilteredTurfGrid } from '@/components/FilterBar';
import { TurfGridSkeleton } from '@/components/TurfCardSkeleton';
import { Button } from '@/components/ui/button';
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
        <section className="relative overflow-hidden pt-[120px] pb-[80px] max-md:pt-[80px] max-md:pb-[48px]">
          <div className="mx-auto max-w-[1200px] px-xl flex items-center justify-between gap-3xl relative max-md:flex-col max-md:text-center max-md:items-center">
            <div className="max-w-[560px] flex flex-col gap-xl max-md:items-center">
              <p className="font-body font-bold text-sm tracking-[0.15em] text-accent">LINEUP</p>
              <h1 className="font-display font-bold leading-[1.1] text-[clamp(2.5rem,6vw,4.5rem)]">
                Football at<br />Dhaka&rsquo;s turfs
              </h1>
              <p className="text-dim text-lg max-w-[440px] max-md:text-center">
                Find a turf, check tonight&rsquo;s slots, and book your game. All the turfs in Dhaka, one place.
              </p>
              <div className="flex gap-lg flex-wrap">
                <Button asChild>
                  <a href="#turfs">Browse turfs</a>
                </Button>
                <Button variant="secondary" asChild>
                  <Link href="/auth/signin">Sign in to book</Link>
                </Button>
              </div>
            </div>
            <div className="shrink-0 animate-[float_6s_ease-in-out_infinite] max-md:[&_svg]:w-[140px] max-md:[&_svg]:h-[140px]" aria-hidden="true">
              <svg viewBox="0 0 200 200" width="200" height="200">
                <circle cx="100" cy="100" r="90" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.3" />
                <circle cx="100" cy="100" r="60" fill="none" stroke="var(--accent)" strokeWidth="1.5" opacity="0.15" />
                <polygon points="100,45 128,63 118,95 82,95 72,63" fill="none" stroke="var(--accent)" strokeWidth="1.5" opacity="0.4" />
                <polygon points="100,120 85,105 90,85 110,85 115,105" fill="var(--accent)" opacity="0.08" />
                <circle cx="100" cy="100" r="4" fill="var(--accent)" opacity="0.6" />
              </svg>
            </div>
            <div className="field-lines" />
          </div>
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
