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
import { healthRoutes } from './modules/health/health.routes';
import { paymentsRoutes } from './modules/payments/payments.routes';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a proxy/load balancer (Vercel, Render): trust it for req.protocol/ip.
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins.length ? env.corsOrigins : true, credentials: true }));
  app.use(pinoHttp());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // Modules. Each owns its slice; add the next one with one more line.
  app.use('/health', healthRoutes);
  app.use('/api/payments', paymentsRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
