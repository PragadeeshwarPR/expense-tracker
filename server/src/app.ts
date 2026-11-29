import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import type { Env } from './config/env';
import { AppError } from './lib/errors';
import { errorHandler, notFoundHandler } from './middleware/error';
import { createRateLimiter } from './middleware/rateLimit';
import { healthRouter } from './modules/health/routes';

export type AppDeps = {
  env: Env;
  logger: Logger;
};

/** Builds the Express app without starting a server, so tests can drive it with supertest. */
export function createApp({ env, logger }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.set('query parser', 'simple'); // no nested objects from ?a[b]=c — avoids operator injection

  app.use(
    pinoHttp({
      logger,
      // Don't log query strings: search terms can contain financial details.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split('?')[0],
        }),
      },
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
    }),
  );

  // API only serves JSON, so lock the CSP right down.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  const allowedOrigins = new Set(env.CORS_ORIGINS);
  app.use(
    cors({
      origin(origin, cb) {
        // Non-browser clients (curl, health checks) send no Origin header.
        if (!origin || allowedOrigins.has(origin)) return cb(null, true);
        cb(AppError.forbidden('Origin not allowed'));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    }),
  );

  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  api.use('/health', healthRouter());
  api.use(createRateLimiter({ windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_MAX }));
  // Feature routers are mounted here phase by phase (auth → me → transactions → imports …).

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
