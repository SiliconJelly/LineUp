import { nightKey, shiftNight } from './game';
import type { Booking, Payment, Referee } from './types';

/** A stretch of turf nights, inclusive, as YYYY-MM-DD. */
export type Period = { from: string; to: string; label: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (key: string) => key.split('-').map(Number) as [number, number, number];
export const dayLabel = (key: string) => {
  const [y, m, d] = parts(key);
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].at(new Date(y, m - 1, d).getDay())} ${d} ${MONTHS.at(m - 1)}`;
};

/** Turf weeks run Saturday to Friday, like the Bangladeshi week. */
export function weekOf(tonight: string, offset = 0): Period {
  const [y, m, d] = parts(tonight);
  const sinceSat = (new Date(y, m - 1, d).getDay() + 1) % 7;
  const from = shiftNight(tonight, -sinceSat + 7 * offset);
  const to = shiftNight(from, 6);
  const [, fm, fd] = parts(from);
  const [, tm, td] = parts(to);
  return { from, to, label: fm === tm ? `${fd}–${td} ${MONTHS.at(fm - 1)}` : `${fd} ${MONTHS.at(fm - 1)} – ${td} ${MONTHS.at(tm - 1)}` };
}

export function monthOf(tonight: string, offset = 0): Period {
  const [y, m] = parts(tonight);
  const first = new Date(y, m - 1 + offset, 1);
  const last = new Date(y, m + offset, 0);
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: key(first), to: key(last), label: `${MONTHS.at(first.getMonth())} ${first.getFullYear()}` };
}

export const inPeriod = (date: string, p: Period) => date >= p.from && date <= p.to;

export type TeamLine = { key: string; label: string; teamId?: string; matches: number; paid: number; owed: number; bookings: Booking[] };

/**
 * What a turf earned in a period. Bookings count on the night they were for;
 * membership payments on the day they came in. Referee fees are what the
 * turf owes its referees for the matches they ran.
 */
export function summarize(bookings: Booking[], payments: Payment[], p: Period, referees: Record<string, Referee>, tonight = nightKey()) {
  const played = bookings.filter((b) => inPeriod(b.date, p) && b.date <= tonight);
  const bookingIncome = played.filter((b) => b.paid).reduce((n, b) => n + b.price, 0);
  // A shared slot's money sits with LineUp until it's confirmed, then LineUp pays the turf: never owed at the desk.
  const owes = (b: Booking) => !b.paid && !b.shared;
  const owed = played.filter(owes).reduce((n, b) => n + b.price, 0);
  const memberPayments = payments.filter((x) => x.memberId && inPeriod(nightKey(x.at), p) && nightKey(x.at) <= tonight);
  const memberIncome = memberPayments.reduce((n, x) => n + x.amount, 0);
  const refFees = played.filter((b) => b.refereeId && (b.date < tonight || b.gameIds.length)).reduce((n, b) => n + (referees[b.refereeId!]?.fee ?? 0), 0);

  const days: { date: string; matches: number; income: number }[] = [];
  for (let d = p.from; d <= p.to; d = shiftNight(d, 1)) {
    const on = played.filter((b) => b.date === d);
    days.push({ date: d, matches: on.length, income: on.filter((b) => b.paid).reduce((n, b) => n + b.price, 0) });
  }

  const teams = new Map<string, TeamLine>();
  for (const b of played) {
    const key = b.teamId ?? b.label;
    const line = teams.get(key) ?? { key, label: b.label, teamId: b.teamId, matches: 0, paid: 0, owed: 0, bookings: [] };
    line.matches++;
    if (b.paid) line.paid += b.price;
    else if (!b.shared) line.owed += b.price;
    line.bookings.push(b);
    teams.set(key, line);
  }

  return {
    matches: played.length,
    bookingIncome,
    memberIncome,
    memberPayments,
    income: bookingIncome + memberIncome,
    owed,
    refFees,
    net: bookingIncome + memberIncome - refFees,
    days,
    byTeam: [...teams.values()].sort((a, b) => b.paid + b.owed - (a.paid + a.owed)),
    unpaid: played.filter(owes).sort((a, b) => (a.date < b.date ? 1 : -1)),
  };
}
