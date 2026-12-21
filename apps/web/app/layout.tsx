import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { Toaster } from '@/components/ui/sonner';
import { AuthProvider } from '@/components/AuthProvider';
import './globals.css';
import { asset } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'LineUp - Football at Dhaka turfs',
  description: 'Find a turf, check tonight\'s slots, and book your game. Football at Dhaka\'s best turfs.',
  icons: { icon: asset('/favicon.png'), apple: asset('/icon.png') },
  openGraph: {
    title: 'LineUp - Football at Dhaka turfs',
    description: 'Find a turf, check tonight\'s slots, and book your game.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0B0D0C',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Anek+Bangla:wght@400;500;600;700&family=Teko:wght@500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <div className="backdrop" aria-hidden="true">
          <div className="backdrop-blob" style={{ background: '#1D4ED8', width: '50vw', height: '50vw', top: '-10%', right: '-5%' }} />
          <div className="backdrop-blob" style={{ background: '#A8E01F', width: '40vw', height: '40vw', top: '15%', left: '-10%', animationDelay: '-5s' }} />
          <div className="backdrop-blob" style={{ background: '#10B981', width: '45vw', height: '45vw', bottom: '-5%', right: '10%', animationDelay: '-10s' }} />
          <div className="backdrop-blob" style={{ background: '#0EA5A4', width: '40vw', height: '40vw', bottom: '5%', left: '-5%', animationDelay: '-14s' }} />
        </div>
        <AuthProvider>
          {children}
        </AuthProvider>
        <Toaster />
      </body>
    </html>
  );
}
