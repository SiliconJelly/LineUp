import { z } from 'zod';

/** The jobs a scheduler can run, and how often each is meant to (for "is it late?"). */
export const JOBS = {
  /** QRs nobody paid go back on sale at every machine; undisputed results count. */
  tick: { everyMinutes: 5 },
  /** Paid drinks that never dropped go back as points. */
  refunds: { everyMinutes: 10 },
  /** Checkout payments whose confirmation never arrived are asked about again. */
  reconcile: { everyMinutes: 10 },
} as const;

export type JobName = keyof typeof JOBS;

export const jobParam = z.object({
  job: z.enum(Object.keys(JOBS) as [JobName, ...JobName[]], { message: `Jobs: ${Object.keys(JOBS).join(', ')}.` }),
});
