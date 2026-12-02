'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Calendar, Clock, MapPin } from 'lucide-react';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useSession } from '@/components/AuthProvider';
import { fetchWorld } from '@/lib/auth';
import { hourLabel, nightKey, taka } from '@/lib/api';
import type { Booking, Turf } from '@/lib/types';
import { Button } from '@/components/ui/button';

function BookingCard({ booking, turf }: { booking: Booking; turf?: Turf }) {
  const nightLabel = new Date(booking.night + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
  });
  const isPast = booking.night < nightKey();

  return (
    <div className={`bg-surface border border-line rounded-card p-xl flex flex-col gap-md transition-opacity ${isPast ? 'opacity-60' : ''}`}>
      <div className="flex justify-between items-start">
        <div className="flex flex-col gap-xs">
          <h3 className="font-semibold text-lg leading-tight">
            {turf ? (
              <Link href={`/turfs/${turf.id}`} className="text-ink no-underline hover:text-accent hover:no-underline">
                {turf.name}
              </Link>
            ) : (
              booking.label
            )}
          </h3>
          {turf && <p className="text-sm text-dim flex items-center gap-xs"><MapPin size={13} /> {turf.area}</p>}
        </div>
        <span className={`text-xs font-medium px-md py-xs rounded-pill border ${
          booking.paid
            ? 'border-go text-go bg-go-soft'
            : isPast
              ? 'border-line text-faint bg-transparent'
              : 'border-warn text-warn bg-warn-soft'
        }`}>
          {booking.paid ? 'Paid' : isPast ? 'Past' : 'Unpaid'}
        </span>
      </div>
      <div className="flex gap-xl text-sm text-dim">
        <span className="flex items-center gap-xs"><Calendar size={14} /> {nightLabel}</span>
        <span className="flex items-center gap-xs"><Clock size={14} /> {hourLabel(booking.hour)}</span>
      </div>
      {turf && (
        <div className="text-sm font-display font-bold text-accent">{taka(turf.price_per_hour)}</div>
      )}
    </div>
  );
}

function EmptyBookings() {
  return (
    <div className="flex flex-col items-center py-3xl gap-xl text-center">
      <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="12" y="16" width="40" height="36" rx="6" stroke="var(--ink-faint)" strokeWidth="2" strokeDasharray="4 3" fill="none" />
        <path d="M12 28h40" stroke="var(--ink-faint)" strokeWidth="2" />
        <circle cx="24" cy="22" r="2" fill="var(--ink-faint)" />
        <circle cx="40" cy="22" r="2" fill="var(--ink-faint)" />
        <circle cx="32" cy="40" r="6" stroke="var(--ink-faint)" strokeWidth="1.5" fill="none" />
        <path d="M29.5 42.5l5-5M34.5 42.5l-5-5" stroke="var(--ink-faint)" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <h2 className="text-xl font-semibold">No bookings yet</h2>
      <p className="text-dim max-w-xs">Find a turf and book a free slot to get started.</p>
      <Button asChild>
        <Link href="/">Browse turfs</Link>
      </Button>
    </div>
  );
}

function BookingsInner() {
  const { token } = useSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [turfs, setTurfs] = useState<Turf[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const w = await fetchWorld(token, nightKey());
        if (cancelled) return;
        setBookings(w.bookings ?? []);
        setTurfs(w.turfs ?? []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load bookings');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  const turfMap = new Map(turfs.map((t) => [t.id, t]));
  const sorted = [...bookings].sort((a, b) => {
    if (a.night !== b.night) return b.night.localeCompare(a.night);
    return b.hour - a.hour;
  });

  if (loading) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center py-3xl gap-lg text-center">
        <p className="text-live">{error}</p>
        <Button variant="secondary" onClick={() => window.location.reload()}>Try again</Button>
      </div>
    );
  }

  if (sorted.length === 0) return <EmptyBookings />;

  const tonight = nightKey();
  const upcoming = sorted.filter((b) => b.night >= tonight);
  const past = sorted.filter((b) => b.night < tonight);

  return (
    <div className="flex flex-col gap-2xl">
      {upcoming.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-lg">Upcoming</h2>
          <div className="flex flex-col gap-md">
            {upcoming.map((b) => <BookingCard key={b.id} booking={b} turf={turfMap.get(b.turf_id)} />)}
          </div>
        </section>
      )}
      {past.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-lg text-dim">Past</h2>
          <div className="flex flex-col gap-md">
            {past.map((b) => <BookingCard key={b.id} booking={b} turf={turfMap.get(b.turf_id)} />)}
          </div>
        </section>
      )}
    </div>
  );
}

export default function BookingsPage() {
  return (
    <>
      <Header />
      <main className="min-h-screen">
        <div className="mx-auto max-w-[800px] px-xl pt-2xl pb-3xl">
          <Link href="/" className="inline-flex items-center gap-sm text-dim text-sm mb-xl no-underline hover:text-accent hover:no-underline">
            <ArrowLeft size={14} /> All turfs
          </Link>
          <h1 className="text-[2rem] font-semibold leading-tight mb-2xl">My bookings</h1>
          <ProtectedRoute>
            <BookingsInner />
          </ProtectedRoute>
        </div>
      </main>
      <Footer />
    </>
  );
}
