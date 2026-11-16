import { useMemo } from 'react';

import { counts, nightKey } from '@/data/game';
import { useLineUp } from '@/store/useLineUp';

/** The signed-in referee: tonight's assignments, finished games and what they've earned this month. */
export function useReferee(now: number) {
  const id = useLineUp((s) => s.session?.userId ?? '');
  const me = useLineUp((s) => s.referees[id]);
  const bookings = useLineUp((s) => s.bookings);
  const matches = useLineUp((s) => s.matches);
  const games = useLineUp((s) => s.games);
  return useMemo(() => {
    const tonight = nightKey(now);
    const month = tonight.slice(0, 7);
    const night = (h: number) => (h < 6 ? h + 24 : h);
    const assigned = Object.values(bookings)
      .filter((b) => b.refereeId === id && b.date === tonight)
      .sort((a, b) => night(a.hour) - night(b.hour));
    const fixtures = Object.values(matches).filter((m) => m.refereeId === id && (m.status !== 'finished' || m.gameId));
    const mine = Object.values(games)
      .filter((g) => g.refereeId === id)
      .sort((a, b) => b.startedAt - a.startedAt);
    const finished = mine.filter((g) => g.status === 'finished');
    // Past nights' assignments count as refereed; tonight's count once a game is played.
    const pastThisMonth = Object.values(bookings).filter((b) => b.refereeId === id && b.date < tonight && b.date.startsWith(month)).length;
    const matchesThisMonth = pastThisMonth + finished.filter((g) => nightKey(g.startedAt).startsWith(month)).length;
    const career = Object.values(bookings).filter((b) => b.refereeId === id && b.date < tonight).length + finished.length;
    return {
      id,
      me,
      assigned,
      fixtures,
      games: mine,
      finished,
      confirmed: finished.filter(counts).length,
      matchesThisMonth,
      career,
      earned: matchesThisMonth * (me?.fee ?? 0),
    };
  }, [id, me, bookings, matches, games, now]);
}
