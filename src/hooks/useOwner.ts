import { useMemo } from 'react';

import { useLineUp } from '@/store/useLineUp';

/** The signed-in owner's turf and its members, payments and bookings. */
export function useOwner() {
  const turfId = useLineUp((s) => s.session?.turfId ?? '');
  const turf = useLineUp((s) => s.turfs[turfId]);
  const allMembers = useLineUp((s) => s.members);
  const allPayments = useLineUp((s) => s.payments);
  const allBookings = useLineUp((s) => s.bookings);
  const allPlans = useLineUp((s) => s.plans);
  return useMemo(() => {
    const members = Object.values(allMembers).filter((m) => m.turfId === turfId);
    const payments = Object.values(allPayments)
      .filter((p) => p.turfId === turfId)
      .sort((a, b) => b.at - a.at);
    const bookings = Object.values(allBookings).filter((b) => b.turfId === turfId);
    const plans = Object.values(allPlans).filter((p) => p.turfId === turfId);
    return { turfId, turf, members, payments, bookings, plans, planById: allPlans };
  }, [turfId, turf, allMembers, allPayments, allBookings, allPlans]);
}
