/**
 * DEVELOPMENT / TEST HARNESS ONLY — never deployed.
 *
 * Runs the real API against a real PostgreSQL, but swaps two external services that need credentials:
 *   • auth: accepts `Bearer test:<name>[:<email>]` instead of Supabase access tokens
 *   • assistant: a scripted engine that calls the real, user-scoped tools (no Gemini key needed)
 * Used to drive the web app end-to-end in a sandbox. Refuses to start when NODE_ENV=production.
 */
import { createHash } from 'node:crypto';

import { pino } from 'pino';

import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { connectDatabase, rawPool } from '../src/lib/db';
import { AppError } from '../src/lib/errors';
import { migrate } from '../src/lib/migrate';
import type { ChatEngine } from '../src/modules/assistant/engine';

if (process.env.NODE_ENV === 'production') {
  console.error('e2e-server is a test harness and refuses to run in production.');
  process.exit(1);
}

const env = loadEnv({ ...process.env, NODE_ENV: 'development', CORS_ORIGINS: process.env.CORS_ORIGINS ?? 'http://localhost:5173' });
const logger = pino({ level: 'warn' });

function uuidFor(name: string): string {
  const h = createHash('sha1').update(`et-test:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const engine: ChatEngine = {
  async run({ history, tools }) {
    const last = history[history.length - 1]?.content.toLowerCase() ?? '';
    const run = (name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.execute(args);
    const month = new Date().toISOString().slice(0, 7);
    const from = `${month}-01`;
    const to = `${month}-31`;
    if (last.includes('categor')) {
      const r = (await run('get_category_breakdown', { from, to })) as { categories: { category: string; formatted: string }[] };
      const top = r.categories[0];
      return top ? `Your biggest category this month is ${top.category} at ${top.formatted}.` : 'You have no expenses recorded this month.';
    }
    const r = (await run('get_spending_summary', { from, to })) as { expenses: { formatted: string; count: number } };
    return `You spent ${r.expenses.formatted} across ${r.expenses.count} transactions this month. (scripted harness answer)`;
  },
};

await connectDatabase(env.DATABASE_URL, logger, { max: 5 });
await migrate(rawPool());
const app = createApp({
  env,
  logger,
  chatEngine: engine,
  verifier: {
    async verify(token) {
      const m = /^test:([\w-]+)(?::(.+))?$/.exec(token);
      if (!m) throw AppError.unauthorized('Invalid or expired session. Please sign in again.');
      return { uid: uuidFor(m[1]!), email: m[2] ?? `${m[1]}@example.test`, name: 'E2E Tester' };
    },
  },
});
app.listen(env.PORT, () => console.log(`e2e harness API on :${env.PORT}`));
