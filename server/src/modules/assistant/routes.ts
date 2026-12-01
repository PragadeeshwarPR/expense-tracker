import { assistantMessageSchema, objectIdSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import type { Env } from '../../config/env';
import { createRateLimiter } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import type { ChatEngine } from './engine';
import { createConversation, deleteConversation, getConversation, listConversations, sendMessage, toConversationDTO, toSummary } from './service';

const idParams = z.object({ id: objectIdSchema });

export function assistantRouter({ env, chatEngine }: { env: Env; chatEngine: ChatEngine | undefined }): Router {
  const r = Router();
  // AI calls cost money: cap per signed-in user, independent of IP.
  const messageLimiter = createRateLimiter({
    windowMs: 60_000,
    limit: env.NODE_ENV === 'test' ? 1000 : 12,
    keyGenerator: (req) => `assistant:${String(req.user.id)}`,
    validate: { keyGeneratorIpFallback: false },
  });

  r.get('/status', (_req, res) => {
    res.json({ enabled: !!chatEngine });
  });

  r.get('/conversations', async (req, res) => {
    res.json({ items: (await listConversations(req.user.id)).map(toSummary) });
  });

  r.post('/conversations', async (req, res) => {
    res.status(201).json(toConversationDTO(await createConversation(req.user.id)));
  });

  r.get('/conversations/:id', validate({ params: idParams }), async (req, res) => {
    res.json(toConversationDTO(await getConversation(req.user.id, req.valid.params.id)));
  });

  r.post('/conversations/:id/messages', messageLimiter, validate({ params: idParams, body: assistantMessageSchema }), async (req, res) => {
    res.json(toConversationDTO(await sendMessage(req.user.id, req.valid.params.id, req.valid.body.content, chatEngine)));
  });

  r.delete('/conversations/:id', validate({ params: idParams }), async (req, res) => {
    await deleteConversation(req.user.id, req.valid.params.id);
    res.status(204).end();
  });

  return r;
}
