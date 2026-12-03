'use client';

interface Props {
  lat: number;
  lng: number;
  name: string;
}

export function MapEmbed({ lat, lng, name }: Props) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) return null;

  const q = encodeURIComponent(name);
  const src = `https://www.google.com/maps/embed/v1/place?key=${key}&q=${q}&center=${lat},${lng}&zoom=16`;

  return (
    <div className="rounded-card overflow-hidden border border-line">
      <iframe
        title={`${name} on map`}
        src={src}
        width="100%"
        height="300"
        style={{ border: 0 }}
        loading="lazy"
        allowFullScreen
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  );
}
