/**
 * Builds the Express app: security + parsing middleware, the module routers,
 * then the not-found and error handlers last. Exported (not started) so it can
 * be listened on by server.ts or wrapped by a serverless entry (api/index.ts).
 */
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { errorHandler, notFound } from './middleware/error';
import { authRoutes } from './modules/auth/auth.routes';
import { healthRoutes } from './modules/health/health.routes';
import { iotRoutes } from './modules/iot/iot.routes';
import { paymentsRoutes } from './modules/payments/payments.routes';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a proxy/load balancer (Vercel, Render): trust it for req.protocol/ip.
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins.length ? env.corsOrigins : true, credentials: true }));
  // Request logs, except under `node --test` (it sets NODE_TEST_CONTEXT), where they bury the results.
  app.use(pinoHttp({ enabled: !process.env.NODE_TEST_CONTEXT }));
  // Keep the exact bytes too: a drinks machine signs its raw poll body,
  // whatever Content-Type it sent.
  const keepRaw = (req: unknown, _res: unknown, buf: Buffer) => {
    (req as express.Request).rawBody = buf.toString('utf8');
  };
  app.use(express.json({ limit: '1mb', verify: keepRaw }));
  app.use(express.urlencoded({ extended: false, verify: keepRaw }));

  // Modules. Each owns its slice; add the next one with one more line.
  app.use('/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/iot', iotRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
