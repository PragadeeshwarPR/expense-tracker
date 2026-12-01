import type { ApiErrorBody } from '@expense-tracker/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';

import { AppError } from '../lib/errors';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

/**
 * Central error handler. Known errors map to a stable `{ error: { code, message } }` body;
 * anything unexpected is logged server-side and returned as a generic 500 with no internals.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError;

  if (err instanceof AppError) {
    appError = err;
  } else if (isPgError(err) && err.code === '23505') {
    appError = AppError.conflict('That already exists');
  } else if (isPgError(err) && (err.code === '23503' || err.code === '23514' || err.code === '22P02')) {
    // FK / CHECK / bad-uuid violations that slipped past input validation: a client error, not a crash.
    req.log?.warn({ pgCode: err.code, constraint: err.constraint }, 'Database constraint rejected a request');
    appError = AppError.validation([{ location: 'body', path: '', message: 'The request conflicts with existing data' }]);
  } else if (err instanceof multer.MulterError) {
    appError =
      err.code === 'LIMIT_FILE_SIZE'
        ? new AppError(413, 'FILE_TOO_LARGE', 'The file is too large for this server.')
        : AppError.badRequest('Invalid file upload');
  } else if (isBodyParserError(err)) {
    appError =
      err.type === 'entity.too.large'
        ? new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large')
        : AppError.badRequest('Malformed JSON body');
  } else {
    req.log?.error({ err }, 'Unhandled error');
    appError = new AppError(500, 'INTERNAL', 'Something went wrong. Please try again.');
  }

  if (appError.status >= 500 && err instanceof AppError) req.log?.error({ err }, 'Server error');

  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
    },
  };
  res.status(appError.status).json(body);
};

function isPgError(err: unknown): err is { code: string; constraint?: string } {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code);
}

function isBodyParserError(err: unknown): err is { type: string; status: number } {
  return typeof err === 'object' && err !== null && 'type' in err && 'status' in err && typeof err.type === 'string' && err.type.startsWith('entity.');
}
