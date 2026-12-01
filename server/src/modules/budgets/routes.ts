import { budgetCopySchema, budgetCreateSchema, budgetMonthQuerySchema, budgetUpdateSchema, objectIdSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { onTransactionChanged } from '../notifications/triggers';
import { budgetStatuses, copyBudgets, createBudget, deleteBudget, toStatus, spentByCategory, updateBudget } from './service';

const idParams = z.object({ id: objectIdSchema });

async function statusOf(userId: Parameters<typeof spentByCategory>[0], b: Awaited<ReturnType<typeof createBudget>>) {
  const spent = await spentByCategory(userId, b.month);
  return toStatus(b, b.categoryId ? (spent.byCat.get(String(b.categoryId)) ?? 0) : spent.overall);
}

export function budgetsRouter(): Router {
  const r = Router();

  /** Budgets for a month together with live spent / remaining / state. */
  r.get('/', validate({ query: budgetMonthQuerySchema }), async (req, res) => {
    res.json({ month: req.valid.query.month, items: await budgetStatuses(req.user.id, req.valid.query.month) });
  });

  r.post('/', validate({ body: budgetCreateSchema }), async (req, res) => {
    const b = await createBudget(req.user.id, req.valid.body);
    await onTransactionChanged(req.user.id, [`${b.month}-01`]);
    res.status(201).json(await statusOf(req.user.id, b));
  });

  r.post('/copy', validate({ body: budgetCopySchema }), async (req, res) => {
    res.json(await copyBudgets(req.user.id, req.valid.body.fromMonth, req.valid.body.toMonth));
  });

  r.patch('/:id', validate({ params: idParams, body: budgetUpdateSchema }), async (req, res) => {
    const b = await updateBudget(req.user.id, req.valid.params.id, req.valid.body);
    await onTransactionChanged(req.user.id, [`${b.month}-01`]);
    res.json(await statusOf(req.user.id, b));
  });

  r.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await deleteBudget(req.user.id, req.valid.params.id);
    res.status(204).end();
  });

  return r;
}
