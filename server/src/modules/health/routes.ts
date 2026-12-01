import { Router } from 'express';

import type { TokenVerifier } from '../../lib/auth/tokenVerifier';
import { isDatabaseReady } from '../../lib/db';

export function healthRouter({ verifier }: { verifier?: TokenVerifier } = {}): Router {
  const router = Router();

  /** Liveness + readiness. Returns 503 when the database is unreachable so load balancers can react. */
  router.get('/', async (_req, res) => {
    const [dbUp, auth] = await Promise.all([isDatabaseReady(), verifier?.status?.()]);
    const db = dbUp ? 'up' : 'down';
    res.status(dbUp ? 200 : 503).json({
      status: dbUp && (auth === undefined || auth === 'ok') ? 'ok' : 'degraded',
      db,
      ...(auth ? { auth } : {}),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  return router;
}
