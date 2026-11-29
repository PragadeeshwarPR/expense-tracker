import { rateLimit, type Options } from 'express-rate-limit';

import { AppError } from '../lib/errors';

/**
 * Rate limiter factory. Responses use the standard error body and `RateLimit-*` headers.
 * Route-specific limiters (imports, AI assistant) are built with tighter settings in later phases;
 * once auth exists they key on the user id instead of the IP.
 */
export function createRateLimiter(opts: Partial<Options> & { windowMs: number; limit: number }) {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again shortly.')),
    ...opts,
  });
}
