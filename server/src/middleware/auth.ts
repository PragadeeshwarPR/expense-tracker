import type { RequestHandler } from 'express';

import type { TokenVerifier } from '../lib/auth/tokenVerifier';
import { AppError } from '../lib/errors';
import { findOrCreateProfile } from '../modules/users/service';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireAuth. `id` (the verified Supabase user id) is the ONLY source of identity for data access. */
      user: { id: string; email: string };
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
      const profile = await findOrCreateProfile(identity);
      req.user = { id: profile.id, email: profile.email };
      next();
    } catch (err) {
      next(err);
    }
  };
}
