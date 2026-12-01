import {
  objectIdSchema,
  transactionCreateSchema,
  transactionListQuerySchema,
  transactionUpdateSchema,
} from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { onTransactionChanged } from '../notifications/triggers';
import {
  createTransaction,
  deleteTransaction,
  getTransaction,
  listTransactions,
  toTransactionDTO,
  updateTransaction,
} from './service';

const idParams = z.object({ id: objectIdSchema });

export function transactionsRouter(): Router {
  const r = Router();

  r.get('/', validate({ query: transactionListQuerySchema }), async (req, res) => {
    res.json(await listTransactions(req.user.id, req.valid.query));
  });

  r.post('/', validate({ body: transactionCreateSchema }), async (req, res) => {
    const t = await createTransaction(req.user.id, req.valid.body);
    await onTransactionChanged(req.user.id, [req.valid.body.date]);
    res.status(201).json(toTransactionDTO(t));
  });

  r.get('/:id', validate({ params: idParams }), async (req, res) => {
    res.json(toTransactionDTO(await getTransaction(req.user.id, req.valid.params.id)));
  });

  r.patch('/:id', validate({ params: idParams, body: transactionUpdateSchema }), async (req, res) => {
    const t = await updateTransaction(req.user.id, req.valid.params.id, req.valid.body);
    await onTransactionChanged(req.user.id, [req.valid.body.date ?? t.date.toISOString().slice(0, 10)]);
    res.json(toTransactionDTO(t));
  });

  r.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await deleteTransaction(req.user.id, req.valid.params.id);
    res.status(204).end();
  });

  return r;
}
