/** Liveness + what this server has wired up. Safe to expose; no secrets. */
import { Router } from 'express';
import { env, hasDatabase } from '../../config/env.js';
import { methods } from '../payments/payments.service.js';

export const healthRoutes = Router();

healthRoutes.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'lineup-api',
    database: hasDatabase(),
    payments: methods(),
    // Whether a scheduler can run /api/jobs (CRON_SECRET is set). Their last runs: GET /api/jobs.
    jobs: !!env.cronSecret,
    time: new Date().toISOString(),
  });
});
