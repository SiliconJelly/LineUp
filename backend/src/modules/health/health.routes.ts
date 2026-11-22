/** Liveness + what this server has wired up. Safe to expose; no secrets. */
import { Router } from 'express';
import { hasDatabase } from '../../config/env';
import { methods } from '../payments/payments.service';

export const healthRoutes = Router();

healthRoutes.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'lineup-api',
    database: hasDatabase(),
    payments: methods(),
    time: new Date().toISOString(),
  });
});
