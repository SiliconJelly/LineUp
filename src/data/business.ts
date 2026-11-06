import type { Member, Payment, Plan } from './types';

export const DAY = 24 * 60 * 60 * 1000;
/** Members get a nudge this many days before they run out. */
export const DUE_SOON_DAYS = 5;

export type MemberStatus = 'active' | 'due' | 'overdue';

export function memberStatus(m: Member, now = Date.now()): MemberStatus {
  if (m.paidUntil < now) return 'overdue';
  if (m.paidUntil - now < DUE_SOON_DAYS * DAY) return 'due';
  return 'active';
}

export const statusCopy: Record<MemberStatus, { label: string; tone: 'accent' | 'warn' | 'live' }> = {
  active: { label: 'Active', tone: 'accent' },
  due: { label: 'Due soon', tone: 'warn' },
  overdue: { label: 'Overdue', tone: 'live' },
};

export function daysLabel(t: number, now = Date.now()) {
  const d = Math.round((t - now) / DAY);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

export const shortDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function startOfMonth(now = Date.now()) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

export function collectedThisMonth(payments: Payment[], now = Date.now()) {
  const from = startOfMonth(now);
  return payments.filter((p) => p.at >= from).reduce((t, p) => t + p.amount, 0);
}

/** What a member owes to be paid up: their plan price, if overdue or due. */
export function owed(m: Member, plan: Plan | undefined, now = Date.now()) {
  return plan && memberStatus(m, now) !== 'active' ? plan.price : 0;
}

/** The public registration and payment page for a turf. */
export const joinUrl = (turfId: string) => `turfy.app/join/${turfId}`;
