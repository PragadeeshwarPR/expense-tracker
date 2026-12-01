import type { RequestHandler } from 'express';
import type { Types } from 'mongoose';

import type { TokenVerifier } from '../lib/auth/tokenVerifier';
import { AppError } from '../lib/errors';
import { findOrCreateUser } from '../modules/users/service';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireAuth. `id` is the ONLY source of user identity for data access. */
      user: { id: Types.ObjectId; firebaseUid: string; email: string };
    }
  }
}

export function requireAuth(verifier: TokenVerifier): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.headers.authorization;
      const match = header && /^Bearer\s+(\S+)$/i.exec(header);
      if (!match) throw AppError.unauthorized();
      const identity = await verifier.verify(match[1]!);
      const user = await findOrCreateUser(identity);
      req.user = { id: user._id, firebaseUid: user.firebaseUid, email: user.email };
      next();
    } catch (err) {
      next(err);
    }
  };
}
