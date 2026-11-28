/** Thin HTTP layer for scheduled jobs: check the scheduler's secret, validate, run, send. */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { parse } from '../../lib/http.js';
import { serverBackend } from '../../lib/supabase.js';
import { bearer } from '../../middleware/auth.js';
import { jobParam } from './jobs.schema.js';
import * as jobs from './jobs.service.js';

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Only a caller holding CRON_SECRET (as a Bearer token) runs jobs or sees their runs. */
export function requireCron(req: Request, res: Response, next: NextFunction): void {
  if (!env.cronSecret) {
    res.status(503).json({ error: 'Set CRON_SECRET on this server to run jobs.' });
    return;
  }
  const given = bearer(req);
  // Compared as digests, so the time taken says nothing about the secret.
  if (!given || !timingSafeEqual(digest(given), digest(env.cronSecret))) {
    res.status(401).json({ error: "Send the scheduler's secret." });
    return;
  }
  if (!serverBackend()) {
    res.status(503).json({ error: 'This server has no database configured.' });
    return;
  }
  next();
}

export async function run(req: Request, res: Response): Promise<void> {
  const { job } = parse(jobParam, req.params, 'Pick a job.');
  res.json(await jobs.runJob(job));
}

export async function status(_req: Request, res: Response): Promise<void> {
  res.json({ jobs: await jobs.jobStatus() });
}
