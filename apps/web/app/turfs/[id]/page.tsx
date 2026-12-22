import { notFound } from 'next/navigation';
import Link from 'next/link';
import NotFound from '@/app/not-found';
import { Star, ArrowLeft } from 'lucide-react';
import { getTurfs, getSlots, nightKey, taka } from '@/lib/api';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Badge } from '@/components/ui/badge';
import { NightSlots } from '@/components/NightSlots';
import { MapEmbed } from '@/components/MapEmbed';
import { ShareButton } from '@/components/ShareButton';
import { BookCta } from '@/components/BookCta';

const staticExport = process.env.STATIC_EXPORT === '1';
const placeholderId = '_';

export async function generateStaticParams() {
  // Keep the dynamic route exportable even when there are no turfs.
  const none = staticExport ? [{ id: placeholderId }] : [];
  if (staticExport && !process.env.NEXT_PUBLIC_API_BASE) return none;
  try {
    const turfs = await getTurfs();
    return turfs.length ? turfs.map((t) => ({ id: t.id })) : none;
  } catch {
    return none;
  }
}

export default async function TurfDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // The placeholder has no data. Render it directly so the static exporter
  // never has to fetch slots or resolve a thrown notFound() for this path.
  if (staticExport && id === placeholderId) {
    return (
      <>
        <meta name="robots" content="noindex" />
        <NotFound />
      </>
    );
  }

  const tonight = nightKey();
  const [turfs, slots] = await Promise.all([getTurfs(), getSlots(tonight)]).catch(() => [[], []] as const);

  const turf = turfs.find((t) => t.id === id);
  if (!turf) notFound();

  const turfSlots = slots.filter((s) => s.turf_id === turf.id);
  const freeHours = turfSlots.filter((s) => !s.taken);

  return (
    <>
      <Header />
      <main id="main" className="min-h-screen">
        <div className="mx-auto max-w-[1200px] px-xl pt-2xl pb-3xl">
          <Link href="/" className="inline-flex items-center gap-sm text-dim text-sm mb-xl no-underline hover:text-accent hover:no-underline">
            <ArrowLeft size={14} /> All turfs
          </Link>

          <div className="flex justify-between items-start gap-2xl mb-3xl max-md:flex-col">
            <div className="flex flex-col gap-lg">
              <div className="flex items-center gap-lg">
                <h1 className="text-[2rem] font-semibold leading-tight max-md:text-2xl">{turf.name}</h1>
                <ShareButton title={turf.name} />
              </div>
              <p className="text-dim">{turf.area} &middot; {turf.address}</p>
              <div className="flex flex-wrap gap-sm">
                {turf.formats.map((f) => <Badge key={f}>{f}</Badge>)}
                {turf.rooftop && <Badge>⬆ Rooftop</Badge>}
                {turf.amenities.map((a) => <Badge key={a}>{a}</Badge>)}
              </div>
            </div>
            <div className="flex flex-col items-end gap-md shrink-0 max-md:items-start">
              <div className="flex items-baseline gap-1">
                <span className="font-display font-bold text-[2.5rem] leading-none">{taka(turf.price_per_hour)}</span>
                <span className="text-[0.8125rem] text-faint">/hour</span>
              </div>
              {turf.rating > 0 && (
                <div className="flex items-center gap-1.5">
                  <Star size={18} fill="var(--accent)" stroke="none" />
                  <span className="font-semibold text-lg">{turf.rating.toFixed(1)}</span>
                </div>
              )}
            </div>
          </div>

          <NightSlots
            turfId={turf.id}
            turfName={turf.name}
            turfPrice={turf.price_per_hour}
            initialSlots={turfSlots}
            initialNight={tonight}
          />

          {freeHours.length > 0 && <BookCta turfName={turf.name} />}

          {/* Location */}
          <section className="flex flex-col gap-lg">
            <h2 className="text-xl font-semibold leading-snug">Location</h2>
            <p className="text-dim">{turf.address}, {turf.area}</p>
            <MapEmbed lat={turf.lat} lng={turf.lng} name={turf.name} />
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
