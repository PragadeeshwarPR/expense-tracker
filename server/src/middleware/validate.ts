import type { RequestHandler } from 'express';
import type { z } from 'zod';

import { AppError } from '../lib/errors';

type Schemas = {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
};

export type Validated<B = unknown, Q = unknown, P = unknown> = { body: B; query: Q; params: P };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Parsed & validated input. Handlers must read from here, never from raw req.body/query. */
      valid: Validated<any, any, any>;
    }
  }
}

/** Validates body/query/params with zod and stores the parsed result on `req.valid`. */
export function validate(schemas: Schemas): RequestHandler {
  return (req, _res, next) => {
    const out: Validated = { body: undefined, query: undefined, params: undefined };
    const issues: { location: string; path: string; message: string }[] = [];

    for (const location of ['body', 'query', 'params'] as const) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location] ?? {});
      if (result.success) {
        out[location] = result.data;
      } else {
        for (const issue of result.error.issues) {
          issues.push({ location, path: issue.path.join('.'), message: issue.message });
        }
      }
    }

    if (issues.length) return next(AppError.validation(issues));
    req.valid = out;
    next();
  };
}
