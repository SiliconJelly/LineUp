'use client';

import { useState, useEffect, useCallback } from 'react';
import type { Slot } from '@/lib/types';
import { hourLabel } from '@/lib/api';

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:8080';

function nightKey(now = new Date()): string {
  const h = now.getHours();
  const d = h < 6 ? new Date(now.getTime() - 86400_000) : now;
  return d.toISOString().slice(0, 10);
}

function nightsFromToday(): { key: string; label: string }[] {
  const now = new Date();
  const tonight = nightKey(now);
  const base = new Date(tonight + 'T00:00:00');
  return [0, 1, 2].map((offset) => {
    const d = new Date(base.getTime() + offset * 86400_000);
    const key = d.toISOString().slice(0, 10);
    const label =
      offset === 0
        ? 'Tonight'
        : offset === 1
          ? 'Tomorrow'
          : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    return { key, label };
  });
}

interface Props {
  turfId: string;
  turfName: string;
  initialSlots: Slot[];
  initialNight: string;
}

export function NightSlots({ turfId, turfName, initialSlots, initialNight }: Props) {
  const nights = nightsFromToday();
  const [selected, setSelected] = useState(initialNight);
  const [slots, setSlots] = useState(initialSlots);
  const [loading, setLoading] = useState(false);

  const fetchSlots = useCallback(async (night: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${BASE}/api/public/turfs/slots?night=${night}`);
      if (!res.ok) throw new Error();
      const all: Slot[] = await res.json();
      setSlots(all.filter((s) => s.turf_id === turfId));
    } catch {
      setSlots([]);
    } finally {
      setLoading(false);
    }
  }, [turfId]);

  useEffect(() => {
    if (selected !== initialNight) fetchSlots(selected);
    else setSlots(initialSlots);
  }, [selected, initialNight, initialSlots, fetchSlots]);

  const freeCount = slots.filter((s) => !s.taken).length;

  return (
    <section className="mb-3xl">
      <div className="flex items-center justify-between gap-lg mb-lg max-sm:flex-col max-sm:items-start max-sm:gap-md">
        <h2 className="text-xl font-semibold leading-snug">
          {selected === initialNight ? "Tonight’s slots" : `Slots for ${nights.find((n) => n.key === selected)?.label}`}
        </h2>
        <div className="flex gap-sm">
          {nights.map((n) => (
            <button
              key={n.key}
              onClick={() => setSelected(n.key)}
              className={`px-lg py-xs rounded-pill text-sm font-medium border transition-colors cursor-pointer ${
                n.key === selected
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-transparent text-dim border-line-strong hover:border-accent hover:text-accent'
              }`}
            >
              {n.label}
            </button>
          ))}
        </div>
      </div>

      <p className="text-[0.8125rem] text-faint mb-xl">
        {loading
          ? 'Loading…'
          : `${freeCount} of ${slots.length} slots free. Sign in to book.`}
      </p>

      {slots.length === 0 && !loading ? (
        <p className="text-dim">No slot data available.</p>
      ) : (
        <div className={`grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-md max-md:grid-cols-[repeat(auto-fill,minmax(80px,1fr))] ${loading ? 'opacity-50 pointer-events-none' : ''}`}>
          {slots.map((s) => (
            <div
              key={s.hour}
              className={`slot ${s.taken ? 'slot-taken' : 'slot-free'}`}
            >
              <span>{hourLabel(s.hour)}</span>
              <span className="text-xs font-body font-medium">
                {s.taken ? 'Taken' : 'Free'}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
