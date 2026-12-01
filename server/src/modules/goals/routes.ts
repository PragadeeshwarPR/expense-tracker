import { contributionCreateSchema, goalCreateSchema, goalUpdateSchema, idSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { addContribution, createGoal, deleteGoal, listGoals, removeContribution, updateGoal } from './service';

const idParams = z.object({ id: idSchema });
const contribParams = z.object({ id: idSchema, cid: idSchema });

export function goalsRouter(): Router {
  const r = Router();
  r.get('/', async (req, res) => {
    res.json({ items: await listGoals(req.user.id) });
  });
  r.post('/', validate({ body: goalCreateSchema }), async (req, res) => {
    res.status(201).json(await createGoal(req.user.id, req.valid.body));
  });
  r.patch('/:id', validate({ params: idParams, body: goalUpdateSchema }), async (req, res) => {
    res.json(await updateGoal(req.user.id, req.valid.params.id, req.valid.body));
  });
  r.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await deleteGoal(req.user.id, req.valid.params.id);
    res.status(204).end();
  });
  r.post('/:id/contributions', validate({ params: idParams, body: contributionCreateSchema }), async (req, res) => {
    res.status(201).json(await addContribution(req.user.id, req.valid.params.id, req.valid.body));
  });
  r.delete('/:id/contributions/:cid', validate({ params: contribParams }), async (req, res) => {
    res.json(await removeContribution(req.user.id, req.valid.params.id, req.valid.params.cid));
  });
  return r;
}
