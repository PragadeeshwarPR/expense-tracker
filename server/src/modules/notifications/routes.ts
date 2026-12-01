import { objectIdSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { listNotifications, markAllRead, markRead, toNotificationDTO } from './service';

export function notificationsRouter(): Router {
  const r = Router();
  r.get('/', validate({ query: z.object({ unread: z.enum(['true', 'false']).default('false') }) }), async (req, res) => {
    res.json(await listNotifications(req.user.id, req.valid.query.unread === 'true'));
  });
  r.post('/read-all', async (req, res) => {
    await markAllRead(req.user.id);
    res.status(204).end();
  });
  r.patch('/:id', validate({ params: z.object({ id: objectIdSchema }) }), async (req, res) => {
    res.json(toNotificationDTO(await markRead(req.user.id, req.valid.params.id)));
  });
  return r;
}
