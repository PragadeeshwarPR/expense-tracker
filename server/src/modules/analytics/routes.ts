import { analyticsRangeSchema, isoDateSchema, monthSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { categoryComparison, incomeExpenseSeries, savingsTrend } from './service';
import { buildDashboard } from './dashboard';

const rangeOnly = z.object({ from: isoDateSchema, to: isoDateSchema });

export function analyticsRouter(): Router {
  const r = Router();
  r.get('/series', validate({ query: analyticsRangeSchema }), async (req, res) => {
    const { from, to, granularity } = req.valid.query;
    res.json({ granularity, points: await incomeExpenseSeries(req.user.id, from, to, granularity) });
  });
  r.get('/categories', validate({ query: rangeOnly }), async (req, res) => {
    res.json({ items: await categoryComparison(req.user.id, req.valid.query.from, req.valid.query.to) });
  });
  r.get(
    '/savings-trend',
    validate({ query: z.object({ month: monthSchema, months: z.coerce.number().int().min(2).max(36).default(12) }) }),
    async (req, res) => {
      res.json({ points: await savingsTrend(req.user.id, req.valid.query.month, req.valid.query.months) });
    },
  );
  return r;
}

export function dashboardRouter(): Router {
  const r = Router();
  r.get('/', validate({ query: z.object({ month: monthSchema }) }), async (req, res) => {
    res.json(await buildDashboard(req.user.id, req.valid.query.month));
  });
  return r;
}
