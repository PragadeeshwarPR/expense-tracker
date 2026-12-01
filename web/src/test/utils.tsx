import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';

import { Providers } from '@/app/Providers';
import { routes } from '@/app/router';
import type { AuthClient, AuthUser } from '@/lib/auth-client';
import { DEFAULT_CATEGORIES, type UserDTO } from '@expense-tracker/shared';

export const USER: AuthUser = { uid: 'u1', email: 'asha@example.test', displayName: 'Asha', providers: ['email'] };

export function fakeClient(user: AuthUser | null = USER, overrides: Partial<AuthClient> = {}): AuthClient & { calls: Record<string, unknown[][]> } {
  const calls: Record<string, unknown[][]> = {};
  const track = <A extends unknown[], R>(name: string, fn: (...a: A) => R) => (...a: A): R => { (calls[name] ??= []).push(a); return fn(...a); };
  let current = user;
  const listeners = new Set<(u: AuthUser | null) => void>();
  const client: AuthClient = {
    configured: true,
    onChange: (cb) => { listeners.add(cb); queueMicrotask(() => cb(current)); return () => listeners.delete(cb); },
    signIn: track('signIn', async () => { current = USER; listeners.forEach((l) => l(current)); }),
    signUp: track('signUp', async () => { current = USER; listeners.forEach((l) => l(current)); return { needsConfirmation: false }; }),
    signInWithGoogle: track('google', async () => {}),
    signOut: track('signOut', async () => { current = null; listeners.forEach((l) => l(null)); }),
    sendPasswordReset: track('reset', async () => {}),
    updatePassword: track('updatePassword', async () => {}),
    getToken: async () => (current ? 'test-token' : null),
    reauthenticate: track('reauth', async () => {}),
    deleteIdentity: track('deleteIdentity', async () => {}),
    ...overrides,
  };
  return Object.assign(client, { calls });
}

export const ME: UserDTO = {
  id: 'me1', email: 'asha@example.test', displayName: 'Asha', hasDemoData: false, createdAt: '2026-01-01T00:00:00.000Z',
  preferences: { theme: 'system', currency: 'INR', notifications: { budgetAlerts: true, goalMilestones: true, importComplete: true, weeklySummary: false } },
};

export const CATEGORIES = DEFAULT_CATEGORIES.map((c, i) => ({ id: `cat${i}`, slug: c.slug, name: c.name, kind: c.kind, icon: c.icon, color: c.color, keywords: c.keywords, isDefault: true }));

export const DASHBOARD = {
  month: '2026-11',
  totals: { incomeMinor: 8500000, expenseMinor: 1234550, netMinor: 7265450 },
  allTime: { incomeMinor: 8500000, expenseMinor: 1234550, savedInGoalsMinor: 500000, balanceMinor: 6765450 },
  monthlySeries: [{ bucket: '2026-11-01', incomeMinor: 8500000, expenseMinor: 1234550 }],
  categories: [{ categoryId: 'cat0', totalMinor: 1234550, count: 3, previousMinor: 0 }],
  recent: [{ id: 't1', type: 'expense', amountMinor: 45000, currency: 'INR', date: '2026-11-10', description: 'Team lunch', categoryId: 'cat0', paymentMethod: 'upi', tags: [], source: { adapter: 'manual' }, isDemo: false, createdAt: '', updatedAt: '' }],
  budgets: [], goals: [], hasDemoData: false, transactionCount: 3,
};

type Handler = (req: { url: URL; method: string; body: unknown }) => unknown | { status: number; body: unknown };
export type ApiMock = Record<string, Handler | unknown>;

/** Routes fetch() calls to handlers by "METHOD /path" — a stand-in for the real API, per test. */
export function mockApi(routesMap: ApiMock) {
  const defaults: ApiMock = {
    'GET /health': { status: 'ok', db: 'up', uptimeSeconds: 1 },
    'GET /me': ME,
    'GET /categories': { items: CATEGORIES },
    'GET /notifications': { items: [], unread: 0 },
  };
  const table = { ...defaults, ...routesMap };
  const calls: { key: string; body: unknown }[] = [];
  return {
    calls,
    install() {
      return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(String(input), 'http://localhost');
        const method = (init?.method ?? 'GET').toUpperCase();
        const key = `${method} ${url.pathname.replace('/api/v1', '')}`;
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
        calls.push({ key, body });
        const entry = table[key];
        if (entry === undefined) return new Response(JSON.stringify({ error: { code: 'ROUTE_NOT_FOUND', message: `unmocked ${key}` } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
        const out = typeof entry === 'function' ? (entry as Handler)({ url, method, body }) : entry;
        const isStatus = out && typeof out === 'object' && 'status' in out && 'body' in out;
        const status = isStatus ? (out as { status: number }).status : 200;
        const payload = isStatus ? (out as { body: unknown }).body : out;
        if (status === 204) return new Response(null, { status });
        return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
      });
    },
  };
}

export function renderApp(path: string, client: AuthClient) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <Providers authClient={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { router, ...utils };
}
