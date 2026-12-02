'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useSession } from '@/components/AuthProvider';
import { bookSlot } from '@/lib/auth';
import { hourLabel, taka } from '@/lib/api';
import { toast } from 'sonner';

interface Props {
  turfId: string;
  turfName: string;
  night: string;
  hour: number;
  price: number;
  onClose: () => void;
}

export function BookingDialog({ turfId, turfName, night, hour, price, onClose }: Props) {
  const { token } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  async function handleBook() {
    if (!token) { router.push('/auth/signin'); return; }
    setBusy(true);
    setError('');
    try {
      await bookSlot(token, turfId, night, hour);
      setSuccess(true);
      toast.success('Slot booked!');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Something went wrong';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const nightLabel = new Date(night + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
  });

  return (
    <div className="fixed inset-0 z-200 flex items-center justify-center p-xl" onClick={onClose}>
      <div className="absolute inset-0 bg-scrim" />
      <div
        className="relative bg-surface border border-line rounded-card p-2xl max-w-md w-full flex flex-col gap-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Book slot"
      >
        {success ? (
          <>
            <div className="flex flex-col items-center text-center gap-lg">
              <div className="w-16 h-16 rounded-full bg-go-soft flex items-center justify-center">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--go)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <h2 className="text-xl font-semibold">Booked!</h2>
              <p className="text-dim">
                {turfName} &middot; {nightLabel} &middot; {hourLabel(hour)}
              </p>
              <p className="text-sm text-faint">Pay at the turf or through the app.</p>
            </div>
            <div className="flex gap-md">
              <Button variant="secondary" className="flex-1" onClick={onClose}>Done</Button>
              <Button className="flex-1" onClick={() => router.push('/bookings')}>My bookings</Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="text-xl font-semibold">Confirm booking</h2>
            <div className="flex flex-col gap-md">
              <div className="flex justify-between">
                <span className="text-dim">Turf</span>
                <span className="font-medium">{turfName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-dim">Night</span>
                <span className="font-medium">{nightLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-dim">Time</span>
                <span className="font-display font-bold text-xl">{hourLabel(hour)}</span>
              </div>
              <div className="h-px bg-line my-xs" />
              <div className="flex justify-between">
                <span className="text-dim">Price</span>
                <span className="font-display font-bold text-xl">{taka(price)}</span>
              </div>
            </div>
            {error && <p className="text-live text-sm">{error}</p>}
            <div className="flex gap-md">
              <Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>Cancel</Button>
              <Button className="flex-1" onClick={handleBook} disabled={busy}>
                {busy ? 'Booking…' : 'Book this slot'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
