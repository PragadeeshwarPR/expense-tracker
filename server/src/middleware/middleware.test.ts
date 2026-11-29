import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AppError } from '../lib/errors';
import { errorHandler } from './error';
import { validate } from './validate';

function appWith(register: (app: express.Express) => void) {
  const app = express();
  app.set('query parser', 'simple');
  app.use(express.json());
  register(app);
  app.use(errorHandler);
  return app;
}

describe('validate()', () => {
  const app = appWith((a) =>
    a.post(
      '/items/:id',
      validate({
        params: z.object({ id: z.string().regex(/^\d+$/) }),
        query: z.object({ dryRun: z.enum(['true', 'false']).default('false') }),
        body: z.object({ name: z.string().trim().min(1), qty: z.int().positive() }),
      }),
      (req, res) => res.json(req.valid),
    ),
  );

  it('passes parsed & transformed values on req.valid', async () => {
    const res = await request(app).post('/items/42').send({ name: '  pen ', qty: 3, extra: 'ignored' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ params: { id: '42' }, query: { dryRun: 'false' }, body: { name: 'pen', qty: 3 } });
  });

  it('collects every issue with its location', async () => {
    const res = await request(app).post('/items/abc?dryRun=maybe').send({ name: '', qty: 1.5 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    const locations = res.body.error.details.map((d: { location: string; path: string }) => `${d.location}.${d.path}`);
    expect(locations).toEqual(expect.arrayContaining(['params.id', 'query.dryRun', 'body.name', 'body.qty']));
  });
});

describe('errorHandler', () => {
  it('maps AppError to its status and code', async () => {
    const app = appWith((a) =>
      a.get('/x', () => {
        throw AppError.conflict('Already exists');
      }),
    );
    const res = await request(app).get('/x');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: 'CONFLICT', message: 'Already exists' } });
  });

  it('hides unexpected errors (async too) behind a generic 500', async () => {
    const app = appWith((a) =>
      a.get('/boom', async () => {
        throw new Error('connection string mongodb://user:secret@host leaked');
      }),
    );
    const res = await request(app).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
