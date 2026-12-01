import { Router } from 'express';

import { isDatabaseReady } from '../../lib/db';

export function healthRouter(): Router {
  const router = Router();

  /** Liveness + readiness. Returns 503 when the database is unreachable so load balancers can react. */
  router.get('/', async (_req, res) => {
    const db = (await isDatabaseReady()) ? 'up' : 'down';
    res.status(db === 'up' ? 200 : 503).json({
      status: db === 'up' ? 'ok' : 'degraded',
      db,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  return router;
}
