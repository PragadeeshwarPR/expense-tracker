import { contributionCreateSchema, goalCreateSchema, goalUpdateSchema, objectIdSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { addContribution, createGoal, deleteGoal, listGoals, removeContribution, toGoalDTO, updateGoal } from './service';

const idParams = z.object({ id: objectIdSchema });
const contribParams = z.object({ id: objectIdSchema, cid: objectIdSchema });

export function goalsRouter(): Router {
  const r = Router();
  r.get('/', async (req, res) => {
    res.json({ items: (await listGoals(req.user.id)).map(toGoalDTO) });
  });
  r.post('/', validate({ body: goalCreateSchema }), async (req, res) => {
    res.status(201).json(toGoalDTO(await createGoal(req.user.id, req.valid.body)));
  });
  r.patch('/:id', validate({ params: idParams, body: goalUpdateSchema }), async (req, res) => {
    res.json(toGoalDTO(await updateGoal(req.user.id, req.valid.params.id, req.valid.body)));
  });
  r.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await deleteGoal(req.user.id, req.valid.params.id);
    res.status(204).end();
  });
  r.post('/:id/contributions', validate({ params: idParams, body: contributionCreateSchema }), async (req, res) => {
    res.status(201).json(toGoalDTO(await addContribution(req.user.id, req.valid.params.id, req.valid.body)));
  });
  r.delete('/:id/contributions/:cid', validate({ params: contribParams }), async (req, res) => {
    res.json(toGoalDTO(await removeContribution(req.user.id, req.valid.params.id, req.valid.params.cid)));
  });
  return r;
}
