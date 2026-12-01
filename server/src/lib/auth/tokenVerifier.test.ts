import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../../app';
import { silentLogger, testEnv } from '../../../test/helpers';
import { createFirebaseVerifier, createUnconfiguredVerifier } from './tokenVerifier';

describe('createFirebaseVerifier', () => {
  const verifier = createFirebaseVerifier('demo-project');

  it('rejects malformed and forged tokens with a generic 401', async () => {
    const forged = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"admin","aud":"demo-project"}').toString('base64url')}.`;
    for (const token of ['garbage', 'a.b.c', forged]) {
      await expect(verifier.verify(token)).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED', message: 'Invalid or expired session. Please sign in again.' });
    }
  });
});

describe('server without Firebase configured', () => {
  it('refuses every authenticated route with 503 instead of letting anyone in', async () => {
    const app = createApp({ env: testEnv(), logger: silentLogger, verifier: createUnconfiguredVerifier() });
    const res = await request(app).get('/api/v1/transactions').set('Authorization', 'Bearer anything');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_NOT_CONFIGURED');
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });
});
