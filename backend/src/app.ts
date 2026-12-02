/**
 * Builds the Express app: security + parsing middleware, the module routers,
 * then the not-found and error handlers last. Exported (not started) so it can
 * be listened on by server.ts or wrapped by a serverless entry (api/index.ts).
 */
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { identify } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/error.js';
import { apiLimiter, publicApiLimiter } from './middleware/rateLimit.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { gamesRoutes } from './modules/games/games.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { identityRoutes } from './modules/identity/identity.routes.js';
import { iotRoutes } from './modules/iot/iot.routes.js';
import { jobsRoutes } from './modules/jobs/jobs.routes.js';
import { matchmakingRoutes } from './modules/matchmaking/matchmaking.routes.js';
import { paymentsRoutes } from './modules/payments/payments.routes.js';
import { shopRoutes } from './modules/shop/shop.routes.js';
import { publicRoutes } from './modules/public/public.routes.js';
import { turfsRoutes } from './modules/turfs/turfs.routes.js';
import { walletRoutes } from './modules/wallet/wallet.routes.js';
import { worldRoutes } from './modules/world/world.routes.js';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a proxy/load balancer (Vercel, Render): trust it for req.protocol/ip.
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins.length ? env.corsOrigins : true, credentials: true }));
  // Request logs, one line each, except under `node --test` (it sets NODE_TEST_CONTEXT), where they bury the results.
  app.use(
    pinoHttp({
      enabled: !process.env.NODE_TEST_CONTEXT && env.logLevel !== 'silent',
      level: env.logLevel === 'silent' ? 'info' : env.logLevel,
      // A request id per request, echoed in x-request-id and in any 5xx body, to find its log line.
      genReqId: (req, res) => {
        const given = req.headers['x-request-id'];
        const id = typeof given === 'string' && /^[\w.-]{8,64}$/.test(given) ? given : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      // What a request was, never what it carried: no headers (tokens, signatures, cookies), no bodies.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res: { statusCode: number }) => ({ status: res.statusCode }),
      },
      redact: { paths: ['req.headers', 'res.headers'], remove: true },
      customProps: (req) => ({ user: (req as express.Request).user?.id }),
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    }),
  );
  // Keep the exact bytes too: a drinks machine signs its raw poll body,
  // whatever Content-Type it sent.
  const keepRaw = (req: unknown, _res: unknown, buf: Buffer) => {
    (req as express.Request).rawBody = buf.toString('utf8');
  };
  app.use(express.json({ limit: '1mb', verify: keepRaw }));
  app.use(express.urlencoded({ extended: false, verify: keepRaw }));
  // Who's calling, if their token checks out (never refuses; requireUser does).
  app.use(identify);

  // Modules. Each owns its slice; add the next one with one more line.
  app.use('/api/public', publicApiLimiter, publicRoutes);
  app.use('/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/iot', iotRoutes);
  // Scheduled jobs, for a scheduler holding CRON_SECRET (not the app).
  app.use('/api/jobs', jobsRoutes);
  // The app's data, as the caller (RLS applies): one read model, then one module per domain.
  app.use(['/api/world', '/api/identity', '/api/turfs', '/api/matchmaking', '/api/games', '/api/shop', '/api/wallet'], apiLimiter);
  app.use('/api/world', worldRoutes);
  app.use('/api/identity', identityRoutes);
  app.use('/api/turfs', turfsRoutes);
  app.use('/api/matchmaking', matchmakingRoutes);
  app.use('/api/games', gamesRoutes);
  app.use('/api/shop', shopRoutes);
  app.use('/api/wallet', walletRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
