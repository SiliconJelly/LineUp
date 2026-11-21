/** Liveness + what this server has wired up. Safe to expose; no secrets. */
import { Router } from 'express';
import { hasDatabase } from '../../config/env';
import { epsConfig } from '../../lib/eps';

export const healthRoutes = Router();

healthRoutes.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'lineup-api',
    database: hasDatabase(),
    payments: !!epsConfig(),
    time: new Date().toISOString(),
  });
});
