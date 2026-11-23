/**
 * Scheduled jobs, mounted at /api/jobs. For a scheduler, not the app: every
 * call needs `Authorization: Bearer <CRON_SECRET>`.
 *
 *   GET  /        → { jobs: [{ name, everyMinutes, lastStartedAt, lastOkAt, lastError, lastResult, runs, failures, late }] }
 *   POST /:job    → { job, ok, result, ms }   run tick | refunds | reconcile | payouts now (500 with the reason if it fails)
 *   GET  /:job    the same, for schedulers that only send GET (Vercel Cron)
 */
import { Router } from 'express';
import { jobsLimiter } from '../../middleware/rateLimit.js';
import * as c from './jobs.controller.js';

export const jobsRoutes = Router();

jobsRoutes.use(jobsLimiter, c.requireCron);
jobsRoutes.get('/', c.status);
jobsRoutes.post('/:job', c.run);
jobsRoutes.get('/:job', c.run);
