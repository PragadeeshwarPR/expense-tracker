import { categoryCreateSchema, categoryUpdateSchema, objectIdSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middleware/validate';
import { createCategory, deleteCategory, listCategories, toCategoryDTO, updateCategory } from './service';

const idParams = z.object({ id: objectIdSchema });

export function categoriesRouter(): Router {
  const r = Router();
  r.get('/', async (req, res) => {
    res.json({ items: (await listCategories(req.user.id)).map(toCategoryDTO) });
  });
  r.post('/', validate({ body: categoryCreateSchema }), async (req, res) => {
    res.status(201).json(toCategoryDTO(await createCategory(req.user.id, req.valid.body)));
  });
  r.patch('/:id', validate({ params: idParams, body: categoryUpdateSchema }), async (req, res) => {
    res.json(toCategoryDTO(await updateCategory(req.user.id, req.valid.params.id, req.valid.body)));
  });
  r.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await deleteCategory(req.user.id, req.valid.params.id);
    res.status(204).end();
  });
  return r;
}
