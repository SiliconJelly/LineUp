import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="min-h-[70vh] flex items-center justify-center">
        <div className="text-center">
          <p className="font-display font-bold text-[6rem] text-accent leading-none">404</p>
          <h1 className="text-xl font-semibold leading-snug mt-lg">Turf not found</h1>
          <p className="text-dim mt-sm mb-xl">
            That page doesn&rsquo;t exist. Maybe the turf closed.
          </p>
          <Button asChild>
            <Link href="/">Back to turfs</Link>
          </Button>
        </div>
      </main>
      <Footer />
    </>
  );
}
