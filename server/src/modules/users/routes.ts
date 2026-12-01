import { profileUpdateSchema } from '@expense-tracker/shared';
import { Router } from 'express';

import type { Env } from '../../config/env';
import { deleteSupabaseUser } from '../../lib/auth/tokenVerifier';
import { validate } from '../../middleware/validate';
import { removeDemoData, seedDemoData } from '../demo/service';
import { deleteAccountData, getProfile, toUserDTO, updateProfile } from './service';

export function meRouter({ env }: { env: Env }): Router {
  const r = Router();

  r.get('/', async (req, res) => {
    res.json(toUserDTO(await getProfile(req.user.id)));
  });

  r.patch('/', validate({ body: profileUpdateSchema }), async (req, res) => {
    res.json(toUserDTO(await updateProfile(req.user.id, req.valid.body)));
  });

  /**
   * Deletes ALL of this user's data, then the Supabase login itself when the server holds the
   * service-role key. `identityDeleted: false` tells the client the login still exists.
   */
  r.delete('/', async (req, res) => {
    await deleteAccountData(req.user.id);
    const identityDeleted =
      env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
        ? await deleteSupabaseUser({ url: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY, userId: req.user.id })
        : false;
    res.json({ deleted: true, identityDeleted });
  });

  r.post('/demo-data', async (req, res) => {
    res.status(201).json(await seedDemoData(req.user.id));
  });

  r.delete('/demo-data', async (req, res) => {
    res.json(await removeDemoData(req.user.id));
  });

  return r;
}
