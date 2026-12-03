'use client';

import { useState, useMemo, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import type { Turf, Slot, Format } from '@/lib/types';
import { TurfCard } from './TurfCard';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

const ALL_FORMATS: Format[] = ['5-a-side', '6-a-side', '7-a-side'];
type SortKey = 'rating' | 'price-asc' | 'price-desc';

export function FilteredTurfGrid({ turfs, slots }: { turfs: Turf[]; slots: Slot[] }) {
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const [formats, setFormats] = useState<Set<Format>>(new Set());
  const [rooftop, setRooftop] = useState(false);
  const [sort, setSort] = useState<SortKey>('rating');

  useEffect(() => {
    const handler = (e: Event) => setSearch((e as CustomEvent<string>).detail);
    window.addEventListener('lineup:search', handler);
    return () => window.removeEventListener('lineup:search', handler);
  }, []);

  const areas = useMemo(() => [...new Set(turfs.map((t) => t.area))].sort(), [turfs]);

  const filtered = useMemo(() => {
    let list = turfs;
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((t) => t.name.toLowerCase().includes(q));
    }
    if (area) list = list.filter((t) => t.area === area);
    if (formats.size) list = list.filter((t) => t.formats.some((f) => formats.has(f)));
    if (rooftop) list = list.filter((t) => t.rooftop);

    list = [...list];
    if (sort === 'price-asc') list.sort((a, b) => a.price_per_hour - b.price_per_hour);
    else if (sort === 'price-desc') list.sort((a, b) => b.price_per_hour - a.price_per_hour);
    return list;
  }, [turfs, search, area, formats, rooftop, sort]);

  const toggleFormat = (f: Format) =>
    setFormats((prev) => {
      const next = new Set(prev);
      next.has(f) ? next.delete(f) : next.add(f);
      return next;
    });

  const hasFilters = search || area || formats.size || rooftop || sort !== 'rating';

  return (
    <>
      <div className="flex flex-wrap items-center gap-md mb-2xl max-md:gap-sm">
        {/* Search */}
        <div className="flex items-center gap-sm flex-[1_1_220px] min-w-[180px] h-[42px] px-md rounded-md bg-surface border border-line transition-colors focus-within:border-accent">
          <Search size={16} className="text-faint shrink-0" />
          <Input
            type="text"
            placeholder="Search turfs…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Area */}
        <select
          value={area}
          onChange={(e) => setArea(e.target.value)}
          className="h-[42px] px-lg rounded-md bg-surface border border-line text-ink font-body text-sm cursor-pointer outline-none transition-colors focus:border-accent"
        >
          <option value="">All areas</option>
          {areas.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>

        {/* Format chips */}
        <div className="flex gap-sm max-md:flex-wrap">
          {ALL_FORMATS.map((f) => (
            <button key={f} onClick={() => toggleFormat(f)} aria-pressed={formats.has(f)}>
              <Badge variant={formats.has(f) ? 'active' : 'default'} className="cursor-pointer hover:border-line-strong transition-colors">
                {f}
              </Badge>
            </button>
          ))}
        </div>

        {/* Rooftop */}
        <button onClick={() => setRooftop((r) => !r)} aria-pressed={rooftop}>
          <Badge variant={rooftop ? 'active' : 'default'} className="cursor-pointer hover:border-line-strong transition-colors">
            ⬆ Rooftop
          </Badge>
        </button>

        {/* Sort */}
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="h-[42px] px-lg rounded-md bg-surface border border-line text-ink font-body text-sm cursor-pointer outline-none transition-colors focus:border-accent"
        >
          <option value="rating">Top rated</option>
          <option value="price-asc">Price: low → high</option>
          <option value="price-desc">Price: high → low</option>
        </select>

        {/* Clear */}
        {hasFilters && (
          <button
            onClick={() => { setSearch(''); setArea(''); setFormats(new Set()); setRooftop(false); setSort('rating'); }}
            className="h-[42px] px-lg rounded-md bg-transparent border border-line text-dim font-body text-[0.8125rem] font-medium cursor-pointer transition-colors hover:text-ink hover:border-line-strong flex items-center gap-xs"
          >
            <X size={14} /> Clear
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="text-center py-3xl text-dim">No turfs match your filters.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-xl max-md:grid-cols-1">
          {filtered.map((turf) => (
            <TurfCard key={turf.id} turf={turf} slots={slots} />
          ))}
        </div>
      )}
    </>
  );
}
