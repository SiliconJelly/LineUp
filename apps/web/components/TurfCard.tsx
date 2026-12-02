import Link from 'next/link';
import { Star } from 'lucide-react';
import type { Turf, Slot } from '@/lib/types';
import { hourLabel, taka } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function TurfCard({ turf, slots }: { turf: Turf; slots?: Slot[] }) {
  const turfSlots = slots?.filter((s) => s.turf_id === turf.id) ?? [];
  const freeCount = turfSlots.filter((s) => !s.taken).length;
  const freeHours = turfSlots.filter((s) => !s.taken).map((s) => s.hour);

  return (
    <Card asChild data-turf-id={turf.id}>
      <Link href={`/turfs/${turf.id}`} className="flex flex-col gap-lg no-underline text-ink hover:no-underline">
        <div className="flex justify-between items-start gap-md">
          <div>
            <h3 className="text-lg font-semibold leading-snug">{turf.name}</h3>
            <p className="text-dim text-sm mt-0.5">{turf.area} &middot; {turf.address}</p>
          </div>
          {turf.rating > 0 && (
            <div className="flex items-center gap-1 font-semibold text-[0.9375rem] shrink-0">
              <Star size={14} fill="var(--accent)" stroke="none" />
              <span>{turf.rating.toFixed(1)}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-sm">
          {turf.formats.map((f) => <Badge key={f}>{f}</Badge>)}
          {turf.rooftop && <Badge>⬆ Rooftop</Badge>}
          {turf.amenities.slice(0, 3).map((a) => <Badge key={a}>{a}</Badge>)}
        </div>

        <div className="flex justify-between items-end gap-md mt-auto pt-md border-t border-line">
          <div className="flex items-baseline gap-1">
            <span className="font-display font-bold text-[1.75rem] leading-none">{taka(turf.price_per_hour)}</span>
            <span className="text-[0.8125rem] text-faint">/hour</span>
          </div>
          <div className="flex flex-col items-end gap-1">
            {freeCount > 0 ? (
              <>
                <span className="text-go font-semibold text-sm">{freeCount} free tonight</span>
                <div className="flex gap-1">
                  {freeHours.slice(0, 4).map((h) => (
                    <span key={h} className="text-xs font-medium px-sm py-0.5 rounded-pill bg-accent-soft text-accent">
                      {hourLabel(h)}
                    </span>
                  ))}
                  {freeHours.length > 4 && (
                    <span className="text-xs font-medium px-sm py-0.5 rounded-pill bg-accent-soft text-accent">
                      +{freeHours.length - 4}
                    </span>
                  )}
                </div>
              </>
            ) : turfSlots.length > 0 ? (
              <span className="text-faint text-sm">Full tonight</span>
            ) : null}
          </div>
        </div>
      </Link>
    </Card>
  );
}
