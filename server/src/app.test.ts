import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { asUser, testApp } from '../test/helpers';

describe('GET /api/v1/health', () => {
  it('reports ok when MongoDB is connected', async () => {
    const res = await request(testApp()).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'up' });
  });

  it('reports 503 when MongoDB is down', async () => {
    const spy = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    try {
      const res = await request(testApp()).get('/api/v1/health');
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', db: 'down' });
    } finally {
      if (spy) Object.defineProperty(mongoose.connection, 'readyState', spy);
      else delete (mongoose.connection as unknown as Record<string, unknown>).readyState;
    }
  });
});

describe('security middleware', () => {
  it('sets hardened headers and hides the framework', async () => {
    const res = await request(testApp()).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('allows configured origins and rejects others', async () => {
    const ok = await request(testApp()).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const bad = await request(testApp()).get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(bad.status).toBe(403);
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    expect(bad.body.error.code).toBe('FORBIDDEN');
  });

  it('rate-limits API routes with a standard error body', async () => {
    const app = testApp({ RATE_LIMIT_MAX: '2' });
    await request(app).get('/api/v1/anything');
    await request(app).get('/api/v1/anything');
    const res = await request(app).get('/api/v1/anything');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['ratelimit-policy']).toBeDefined();
  });

  it('throttles repeated failed sign-ins per IP without penalising successful requests', async () => {
    const app = testApp({ AUTH_FAILURE_LIMIT: '3' });
    for (let i = 0; i < 3; i++) expect((await request(app).get('/api/v1/me').set('Authorization', 'Bearer bad')).status).toBe(401);
    const blocked = await request(app).get('/api/v1/me').set('Authorization', 'Bearer bad');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');

    // A different client making many *successful* requests is never affected.
    const ok = testApp({ AUTH_FAILURE_LIMIT: '3' });
    const u = asUser(ok, 'rl-ok');
    for (let i = 0; i < 10; i++) expect((await u.get('/api/v1/me')).status).toBe(200);
  });

  it('does not rate-limit health checks', async () => {
    const app = testApp({ RATE_LIMIT_MAX: '1' });
    for (let i = 0; i < 3; i++) {
      expect((await request(app).get('/api/v1/health')).status).toBe(200);
    }
  });
});

describe('error handling', () => {
  it('does not reveal which routes exist to signed-out callers', async () => {
    const res = await request(testApp()).get('/api/v1/does-not-exist');
    expect(res.status).toBe(401);
  });

  it('returns a JSON 404 for unknown routes when signed in', async () => {
    const res = await asUser(testApp(), 'app-test').get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'ROUTE_NOT_FOUND', message: 'No route for GET /api/v1/does-not-exist' } });
  });

  it('returns 400 for malformed JSON without leaking parser internals', async () => {
    const res = await asUser(testApp(), 'app-test')
      .post('/api/v1/transactions')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: 'BAD_REQUEST', message: 'Malformed JSON body' });
  });

  it('rejects oversized JSON bodies', async () => {
    const res = await asUser(testApp(), 'app-test')
      .post('/api/v1/transactions')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ x: 'a'.repeat(200_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
