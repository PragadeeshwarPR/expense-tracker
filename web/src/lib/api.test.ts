import { describe, expect, it, vi } from 'vitest';

import { ApiError, apiFetch, setTokenProvider } from './api';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('apiFetch', () => {
  it('sends JSON and the bearer token', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ ok: true }));
    setTokenProvider(async () => 'tok');
    await apiFetch('/things', { method: 'POST', body: { a: 1 } });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('/api/v1/things');
    const headers = init!.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer tok');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(init!.body).toBe('{"a":1}');
  });

  it('turns API error bodies into ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: { code: 'NOT_FOUND', message: 'Gone' } }, 404));
    await expect(apiFetch('/x')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Gone' });
  });

  it('reports network failures distinctly', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await apiFetch('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, code: 'NETWORK' });
  });
});

describe('apiFetch extras', () => {
  it('omits the token for anonymous calls and handles 204', async () => {
    setTokenProvider(async () => 'tok');
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    expect(await apiFetch('/x', { anonymous: true, method: 'DELETE' })).toBeUndefined();
    expect((spy.mock.calls[0]![1]!.headers as Headers).get('Authorization')).toBeNull();
  });
});
