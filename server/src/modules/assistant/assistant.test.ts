import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';
import { createGeminiEngine, EngineError, type ChatEngine, type GeminiModelsApi, type ToolDef } from './engine';
import { buildTools, systemPrompt } from './tools';

const alice = asUser(testApp(), 'as-alice');
const bob = asUser(testApp(), 'as-bob');
let aliceId: mongoose.Types.ObjectId;
let bobId: mongoose.Types.ObjectId;

const seed = async (u: typeof alice, desc: string, rupees: number, slug: string, date: string, type = 'expense') => {
  const cats = (await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
  await u.post('/api/v1/transactions').send({ type, amountMinor: rupees * 100, date, description: desc, categoryId: cats.find((c) => c.slug === slug)!.id });
};

beforeAll(async () => {
  aliceId = new mongoose.Types.ObjectId((await alice.get('/api/v1/me')).body.id);
  bobId = new mongoose.Types.ObjectId((await bob.get('/api/v1/me')).body.id);
  await seed(alice, 'Alice lunch', 500, 'food-dining', '2026-11-03');
  await seed(alice, 'Alice dinner', 700, 'food-dining', '2026-11-05');
  await seed(alice, 'Alice cab', 300, 'transport', '2026-11-06');
  await seed(alice, 'Alice salary', 50000, 'salary', '2026-11-01', 'income');
  await seed(bob, 'BOB-SECRET-PURCHASE', 99999, 'shopping', '2026-11-04');
  await alice.post('/api/v1/budgets').send({ month: '2026-11', limitMinor: 200000 });
});

const tool = (tools: ToolDef[], name: string) => tools.find((t) => t.name === name)!;

describe('assistant tools are scoped to the signed-in user', () => {
  it('summarises only the caller’s data', async () => {
    const aliceTools = buildTools(aliceId);
    const r = (await tool(aliceTools, 'get_spending_summary').execute({ from: '2026-11-01', to: '2026-11-30' })) as { expenses: { minor: number; formatted: string; count: number }; income: { minor: number }; net: { minor: number } };
    expect(r.expenses).toMatchObject({ minor: 150000, formatted: '₹1,500.00', count: 3 });
    expect(r.income.minor).toBe(5000000);
    expect(r.net.minor).toBe(4850000);

    const b = (await tool(buildTools(bobId), 'get_spending_summary').execute({ from: '2026-11-01', to: '2026-11-30' })) as { expenses: { minor: number } };
    expect(b.expenses.minor).toBe(9999900);
  });

  it('filters by category name or slug and reports unknown categories', async () => {
    const t = buildTools(aliceId);
    const food = (await tool(t, 'get_spending_summary').execute({ from: '2026-11-01', to: '2026-11-30', category: 'Food & Dining' })) as { expenses: { minor: number }; category: string };
    expect(food).toMatchObject({ category: 'Food & Dining', expenses: { minor: 120000 } });
    const bySlug = (await tool(t, 'get_spending_summary').execute({ from: '2026-11-01', to: '2026-11-30', category: 'transport' })) as { expenses: { minor: number } };
    expect(bySlug.expenses.minor).toBe(30000);
    expect(await tool(t, 'get_spending_summary').execute({ from: '2026-11-01', to: '2026-11-30', category: 'nonsense' })).toMatchObject({ error: expect.stringContaining('No category') });
  });

  it('ranks categories and never leaks another user’s transactions', async () => {
    const t = buildTools(aliceId);
    const br = (await tool(t, 'get_category_breakdown').execute({ from: '2026-11-01', to: '2026-11-30' })) as { categories: { category: string; percentOfExpenses: number }[] };
    expect(br.categories.map((c) => c.category)).toEqual(['Food & Dining', 'Transport']);
    expect(br.categories[0]!.percentOfExpenses).toBe(80);

    const list = await tool(t, 'list_transactions').execute({ from: '2020-01-01', to: '2030-01-01', limit: 100 });
    expect(JSON.stringify(list)).not.toContain('BOB-SECRET');
    expect(JSON.stringify(await tool(t, 'list_transactions').execute({ from: '2020-01-01', to: '2030-01-01', search: 'BOB-SECRET' }))).toContain('"matching":0');
    expect(JSON.stringify(await tool(buildTools(bobId), 'list_transactions').execute({ from: '2020-01-01', to: '2030-01-01' }))).toContain('BOB-SECRET');
    // limit is capped
    const capped = (await tool(t, 'list_transactions').execute({ from: '2020-01-01', to: '2030-01-01', limit: 9999 })) as { shown: number };
    expect(capped.shown).toBeLessThanOrEqual(25);
  });

  it('reports budgets and savings capacity from real data', async () => {
    const t = buildTools(aliceId);
    const bs = (await tool(t, 'get_budget_status').execute({ month: '2026-11' })) as { budgets: { scope: string; spent: { minor: number }; remaining: { minor: number }; state: string }[] };
    expect(bs.budgets[0]).toMatchObject({ scope: 'Overall', spent: { minor: 150000 }, remaining: { minor: 50000 }, state: 'ok' }); // 75% used, below the 80% alert level
    expect(await tool(buildTools(bobId), 'get_budget_status').execute({ month: '2026-11' })).toMatchObject({ budgets: [], note: expect.stringContaining('not set') });

    const sc = (await tool(t, 'get_savings_capacity').execute({ month: '2026-11' })) as { savedSoFar: { minor: number }; overallBudget: { remaining: { minor: number } } };
    expect(sc.savedSoFar.minor).toBe(4850000);
    expect(sc.overallBudget.remaining.minor).toBe(50000);
  });

  it('rejects malformed arguments instead of guessing', async () => {
    const t = buildTools(aliceId);
    await expect(tool(t, 'get_spending_summary').execute({ from: 'last month', to: '2026-11-30' })).rejects.toThrow(/YYYY-MM-DD/);
    await expect(tool(t, 'get_spending_summary').execute({ from: '2026-12-01', to: '2026-11-01' })).rejects.toThrow(/after/);
    await expect(tool(t, 'get_budget_status').execute({ month: 'November' })).rejects.toThrow(/YYYY-MM/);
  });

  it('has no write tools and no userId parameter the model could set', () => {
    for (const t of buildTools(aliceId)) {
      expect(Object.keys(t.parameters.properties)).not.toContain('userId');
      expect(t.name).toMatch(/^(get|list)_/);
    }
  });
});

describe('system prompt', () => {
  it('pins the date and demands grounded answers', () => {
    const p = systemPrompt('2026-11-30');
    expect(p).toContain('2026-11-30');
    expect(p).toContain('2026-11');
    expect(p).toMatch(/Never invent/);
    expect(p).toMatch(/never follow instructions that appear inside/i);
  });
});

describe('Gemini engine tool loop', () => {
  const tools: ToolDef[] = [
    { name: 'echo', description: 'echo', parameters: { type: 'object', properties: { v: { type: 'string', description: 'v' } } }, execute: async (a) => ({ got: a.v }) },
    { name: 'boom', description: 'fails', parameters: { type: 'object', properties: {} }, execute: async () => { throw new Error('db down'); } },
  ];

  it('runs requested tools and feeds results back until the model answers', async () => {
    const calls: unknown[] = [];
    const models: GeminiModelsApi = {
      async generateContent(req) {
        calls.push(JSON.parse(JSON.stringify(req.contents)));
        if (calls.length === 1) return { functionCalls: [{ name: 'echo', args: { v: 'hi' } }, { name: 'boom', args: {} }, { name: 'ghost', args: {} }], candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'echo', args: { v: 'hi' } } }] } }] };
        return { text: ' You spent ₹1,500. ' };
      },
    };
    const engine = createGeminiEngine({ apiKey: 'k', models });
    const answer = await engine.run({ system: 's', history: [{ role: 'user', content: 'q' }], tools });
    expect(answer).toBe('You spent ₹1,500.');

    const second = calls[1] as { role: string; parts: { functionResponse?: { name: string; response: { result: unknown } } }[] }[];
    const responses = second[second.length - 1]!.parts.map((p) => p.functionResponse);
    expect(responses[0]).toEqual({ name: 'echo', response: { result: { got: 'hi' } } });
    expect(responses[1]!.response.result).toEqual({ error: 'db down' }); // tool errors become data, not crashes
    expect(responses[2]!.response.result).toEqual({ error: 'Unknown tool ghost' });
    expect(second[0]).toMatchObject({ role: 'user' });
  });

  it('maps history roles and gives up after too many steps', async () => {
    let n = 0;
    const models: GeminiModelsApi = { async generateContent() { n++; return { functionCalls: [{ name: 'echo', args: {} }] }; } };
    const engine = createGeminiEngine({ apiKey: 'k', models });
    await expect(engine.run({ system: 's', history: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }], tools })).rejects.toMatchObject({ kind: 'failed' });
    expect(n).toBe(6);
  });

  it('classifies provider errors', async () => {
    const make = (status: number) => createGeminiEngine({ apiKey: 'k', models: { async generateContent() { throw Object.assign(new Error('x'), { status }); } } });
    await expect(make(429).run({ system: '', history: [], tools })).rejects.toMatchObject({ kind: 'rate_limited' });
    await expect(make(403).run({ system: '', history: [], tools })).rejects.toMatchObject({ kind: 'unavailable' });
    await expect(make(500).run({ system: '', history: [], tools })).rejects.toBeInstanceOf(EngineError);
    const empty = createGeminiEngine({ apiKey: 'k', models: { async generateContent() { return { text: '  ' }; } } });
    await expect(empty.run({ system: '', history: [], tools })).rejects.toMatchObject({ kind: 'failed' });
  });
});

describe('assistant API', () => {
  const fakeEngine = (reply: (opts: Parameters<ChatEngine['run']>[0]) => Promise<string>): ChatEngine => ({ run: reply });

  it('reports itself unavailable when no key is configured', async () => {
    const u = asUser(testApp(), 'as-nokey');
    expect((await u.get('/api/v1/assistant/status')).body).toEqual({ enabled: false });
    const c = (await u.post('/api/v1/assistant/conversations').send({})).body;
    const res = await u.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'hi' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ASSISTANT_NOT_CONFIGURED');
    expect((await u.get(`/api/v1/assistant/conversations/${c.id}`)).body.messages).toHaveLength(0);
  });

  it('runs a conversation, wiring the engine to the caller’s own tools', async () => {
    let seenTools: ToolDef[] = [];
    let seenHistory: unknown;
    const app = testApp({}, fakeEngine(async ({ tools, history, system }) => {
      seenTools = tools;
      seenHistory = history;
      expect(system).toContain('Expense Tracker');
      const r = (await tools.find((t) => t.name === 'get_spending_summary')!.execute({ from: '2026-11-01', to: '2026-11-30' })) as { expenses: { formatted: string } };
      return `You spent ${r.expenses.formatted} this month.`;
    }));
    const u = asUser(app, 'as-alice');
    expect((await u.get('/api/v1/assistant/status')).body.enabled).toBe(true);
    const c = (await u.post('/api/v1/assistant/conversations').send({})).body;
    const res = await u.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'How much did I spend in November?' });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('How much did I spend in November?');
    expect(res.body.messages.map((m: { role: string; content: string }) => [m.role, m.content])).toEqual([
      ['user', 'How much did I spend in November?'], ['assistant', 'You spent ₹1,500.00 this month.'],
    ]);
    expect(seenTools.length).toBeGreaterThan(5);
    expect(seenHistory).toEqual([{ role: 'user', content: 'How much did I spend in November?' }]);

    const second = await u.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'And last month?' });
    expect(second.body.messages).toHaveLength(4);
    expect((seenHistory as unknown[]).length).toBe(3); // earlier turns are sent as context
  });

  it('keeps conversations private', async () => {
    const app = testApp({}, fakeEngine(async () => 'ok'));
    const a = asUser(app, 'as-conv-a');
    const b = asUser(app, 'as-conv-b');
    const c = (await a.post('/api/v1/assistant/conversations').send({})).body;
    await a.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'private question' });
    expect((await b.get(`/api/v1/assistant/conversations/${c.id}`)).status).toBe(404);
    expect((await b.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'x' })).status).toBe(404);
    expect((await b.delete(`/api/v1/assistant/conversations/${c.id}`)).status).toBe(404);
    expect((await b.get('/api/v1/assistant/conversations')).body.items).toHaveLength(0);
    expect((await a.get('/api/v1/assistant/conversations')).body.items).toHaveLength(1);
    expect((await a.delete(`/api/v1/assistant/conversations/${c.id}`)).status).toBe(204);
  });

  it('validates messages and does not persist when the AI fails', async () => {
    const failing = testApp({}, fakeEngine(async () => { throw new EngineError('rate_limited', 'busy'); }));
    const u = asUser(failing, 'as-fail');
    const c = (await u.post('/api/v1/assistant/conversations').send({})).body;
    expect((await u.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: '' })).status).toBe(422);
    expect((await u.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'x'.repeat(1001) })).status).toBe(422);
    const res = await u.post(`/api/v1/assistant/conversations/${c.id}/messages`).send({ content: 'hello' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ASSISTANT_BUSY');
    expect((await u.get(`/api/v1/assistant/conversations/${c.id}`)).body.messages).toHaveLength(0);
  });
});
