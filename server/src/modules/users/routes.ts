import { profileUpdateSchema } from '@expense-tracker/shared';
import { Router } from 'express';

import { validate } from '../../middleware/validate';
import { deleteAccountData, toUserDTO, updateProfile } from './service';
import { User } from './model';
import { AppError } from '../../lib/errors';
import { removeDemoData, seedDemoData } from '../demo/service';

export function meRouter(): Router {
  const r = Router();

  r.get('/', async (req, res) => {
    const user = await User.findById(req.user.id);
    if (!user) throw AppError.notFound('Account');
    res.json(toUserDTO(user));
  });

  r.patch('/', validate({ body: profileUpdateSchema }), async (req, res) => {
    res.json(toUserDTO(await updateProfile(req.user.id, req.valid.body)));
  });

  /** Deletes ALL of this user's data. The browser then deletes the Firebase identity itself. */
  r.delete('/', async (req, res) => {
    await deleteAccountData(req.user.id);
    res.status(204).end();
  });

  r.post('/demo-data', async (req, res) => {
    res.status(201).json(await seedDemoData(req.user.id));
  });

  r.delete('/demo-data', async (req, res) => {
    res.json(await removeDemoData(req.user.id));
  });

  return r;
}
