import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { AppError } from '../errors';

export type VerifiedToken = { uid: string; email?: string; name?: string; picture?: string; emailVerified?: boolean };

/** Anything that can turn a bearer token into an identity. Firebase in production, a fake in tests. */
export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken>;
}

/**
 * Verifies Firebase ID tokens (RS256, Google public keys, audience = project id).
 * Only the *project id* is needed — no service-account secret — because verification uses public keys.
 */
export function createFirebaseVerifier(projectId: string): TokenVerifier {
  const app = getApps().find((a) => a.name === 'et-verifier') ?? initializeApp({ projectId }, 'et-verifier');
  const auth = getAuth(app);
  return {
    async verify(token) {
      try {
        const d = await auth.verifyIdToken(token);
        return { uid: d.uid, email: d.email, name: d.name as string | undefined, picture: d.picture, emailVerified: d.email_verified };
      } catch {
        // Never reveal why (expired, wrong audience, malformed…) to the client.
        throw AppError.unauthorized('Invalid or expired session. Please sign in again.');
      }
    },
  };
}

/** Used when Firebase isn't configured: every authenticated route answers 503 instead of silently allowing access. */
export function createUnconfiguredVerifier(): TokenVerifier {
  return {
    async verify() {
      throw new AppError(503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured on the server (FIREBASE_PROJECT_ID).');
    },
  };
}
