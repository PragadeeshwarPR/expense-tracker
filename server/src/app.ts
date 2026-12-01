import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import type { Env } from './config/env';
import type { TokenVerifier } from './lib/auth/tokenVerifier';
import { AppError } from './lib/errors';
import { requireAuth } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/error';
import { createRateLimiter } from './middleware/rateLimit';
import { analyticsRouter, dashboardRouter } from './modules/analytics/routes';
import { assistantRouter } from './modules/assistant/routes';
import type { ChatEngine } from './modules/assistant/engine';
import { budgetsRouter } from './modules/budgets/routes';
import { categoriesRouter } from './modules/categories/routes';
import { goalsRouter } from './modules/goals/routes';
import { healthRouter } from './modules/health/routes';
import { importsRouter } from './modules/imports/routes';
import { notificationsRouter } from './modules/notifications/routes';
import { transactionsRouter } from './modules/transactions/routes';
import { meRouter } from './modules/users/routes';

export type AppDeps = {
  env: Env;
  logger: Logger;
  verifier: TokenVerifier;
  /** Undefined when no Gemini key is configured — the assistant then reports itself as unavailable. */
  chatEngine?: ChatEngine | undefined;
};

/** Builds the Express app without starting a server, so tests can drive it with supertest. */
export function createApp({ env, logger, verifier, chatEngine }: AppDeps): Express {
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
  api.use('/health', healthRouter({ verifier }));
  api.use(createRateLimiter({ windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_MAX }));

  // Brute-force / spam protection: only requests REJECTED for authentication count against this limit,
  // so legitimate users (whose requests succeed) are never throttled by it.
  api.use(
    createRateLimiter({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.AUTH_FAILURE_LIMIT,
      requestWasSuccessful: (_req, res) => res.statusCode !== 401 && res.statusCode !== 403,
      skipSuccessfulRequests: true,
    }),
  );

  // Everything below requires a verified identity; handlers only ever use req.user.id for data access.
  api.use(requireAuth(verifier));
  api.use('/me', meRouter({ env }));
  api.use('/categories', categoriesRouter());
  api.use('/transactions', transactionsRouter());
  api.use('/dashboard', dashboardRouter());
  api.use('/analytics', analyticsRouter());
  api.use('/budgets', budgetsRouter());
  api.use('/goals', goalsRouter());
  api.use('/notifications', notificationsRouter());
  api.use('/imports', importsRouter({ env }));
  api.use('/assistant', assistantRouter({ env, chatEngine }));

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
