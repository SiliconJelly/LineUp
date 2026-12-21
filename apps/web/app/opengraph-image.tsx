import { ImageResponse } from 'next/og';

export const dynamic = 'force-static';
export const alt = 'LineUp — Football at Dhaka turfs';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #0B0D0C 0%, #161A18 50%, #0B0D0C 100%)',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            marginBottom: '32px',
          }}
        >
          <div
            style={{
              width: '80px',
              height: '80px',
              borderRadius: '20px',
              background: '#C6F432',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '52px',
              fontWeight: 700,
              color: '#0B0D0C',
            }}
          >
            L
          </div>
          <span style={{ fontSize: '64px', fontWeight: 700, color: '#F4F7F2' }}>
            LineUp
          </span>
        </div>
        <span style={{ fontSize: '28px', color: '#BAC3B8' }}>
          Find a turf · Check tonight&apos;s slots · Book your game
        </span>
        <div
          style={{
            display: 'flex',
            gap: '12px',
            marginTop: '40px',
          }}
        >
          {['5-a-side', '6-a-side', '7-a-side'].map((f) => (
            <span
              key={f}
              style={{
                padding: '8px 20px',
                borderRadius: '999px',
                border: '1.5px solid rgba(198, 244, 50, 0.3)',
                color: '#C6F432',
                fontSize: '18px',
              }}
            >
              {f}
            </span>
          ))}
        </div>
      </div>
    ),
    { ...size },
  );
}
