import type { ApiErrorBody } from '@expense-tracker/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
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
  } else if (err instanceof mongoose.Error.CastError) {
    appError = AppError.notFound();
  } else if (err instanceof mongoose.Error.ValidationError) {
    appError = AppError.validation(
      Object.values(err.errors).map((e) => ({ location: 'body', path: e.path, message: e.message })),
    );
  } else if (err instanceof multer.MulterError) {
    appError =
      err.code === 'LIMIT_FILE_SIZE'
        ? new AppError(413, 'FILE_TOO_LARGE', 'The file is too large (10 MB maximum).')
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

function isBodyParserError(err: unknown): err is { type: string; status: number } {
  return typeof err === 'object' && err !== null && 'type' in err && 'status' in err && typeof err.type === 'string' && err.type.startsWith('entity.');
}
