import { addDays, daysBetween, monthOf, todayInZone } from '@expense-tracker/shared';

import { db, insertRows, withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { fingerprintOf } from '../transactions/service';

/** Small deterministic PRNG so demo data is varied but reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Draft = { day: string; type: 'expense' | 'income'; slug: string; description: string; merchant?: string; rupees: number; method: string };

export function buildDemoDrafts(today: string, seed = 7): Draft[] {
  const rnd = mulberry32(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  const between = (lo: number, hi: number) => Math.round(lo + rnd() * (hi - lo));
  const out: Draft[] = [];
  const start = addDays(today, -89);

  for (let d = start; d <= today; d = addDays(d, 1)) {
    const dom = Number(d.slice(8));
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    const push = (x: Omit<Draft, 'day'>) => out.push({ day: d, ...x });

    if (dom === 1) push({ type: 'income', slug: 'salary', description: 'Monthly salary', merchant: 'Employer', rupees: 85000, method: 'bank_transfer' });
    if (dom === 3) push({ type: 'expense', slug: 'rent-housing', description: 'House rent', merchant: 'Landlord', rupees: 22000, method: 'upi' });
    if (dom === 5) push({ type: 'expense', slug: 'investments', description: 'Mutual fund SIP', merchant: 'Groww', rupees: 10000, method: 'bank_transfer' });
    if (dom === 8) push({ type: 'expense', slug: 'bills-utilities', description: 'Electricity bill', merchant: 'BESCOM', rupees: between(1400, 2400), method: 'upi' });
    if (dom === 10) push({ type: 'expense', slug: 'bills-utilities', description: 'Broadband', merchant: 'ACT Fibernet', rupees: 999, method: 'upi' });
    if (dom === 12) push({ type: 'expense', slug: 'entertainment', description: 'Netflix subscription', merchant: 'Netflix', rupees: 649, method: 'card' });
    if (dom === 15 && rnd() < 0.6) push({ type: 'income', slug: 'freelance', description: 'Freelance project', merchant: 'Client', rupees: between(8000, 18000), method: 'bank_transfer' });

    if (rnd() < 0.55) {
      const m = pick(['Swiggy', 'Zomato', 'Third Wave Coffee', 'Domino’s Pizza', 'Local restaurant']);
      push({ type: 'expense', slug: 'food-dining', description: `${m} order`, merchant: m, rupees: between(150, 850), method: 'upi' });
    }
    if (dow === 6 || dow === 0 ? rnd() < 0.7 : rnd() < 0.2) {
      const m = pick(['Blinkit', 'BigBasket', 'DMart', 'Zepto']);
      push({ type: 'expense', slug: 'groceries', description: `${m} groceries`, merchant: m, rupees: between(350, 2400), method: 'upi' });
    }
    if (rnd() < 0.45) {
      const m = pick(['Uber', 'Ola', 'Namma Metro', 'Rapido']);
      push({ type: 'expense', slug: 'transport', description: `${m} ride`, merchant: m, rupees: between(40, 420), method: 'upi' });
    }
    if (rnd() < 0.07) {
      const m = pick(['Amazon', 'Myntra', 'Flipkart']);
      push({ type: 'expense', slug: 'shopping', description: `${m} purchase`, merchant: m, rupees: between(499, 3600), method: 'card' });
    }
    if (rnd() < 0.04) push({ type: 'expense', slug: 'health', description: 'Pharmacy', merchant: 'Apollo Pharmacy', rupees: between(120, 1400), method: 'upi' });
    if ((dow === 6 || dow === 5) && rnd() < 0.15) push({ type: 'expense', slug: 'entertainment', description: 'Movie tickets', merchant: 'BookMyShow', rupees: between(400, 1100), method: 'upi' });
  }
  return out;
}

const GOALS = [
  { name: 'Goa trip', target: 6_000_000, saved: 2_500_000, icon: 'Plane', color: '#06B6D4', days: 120, contributions: [[1_500_000, -40, 'Initial deposit'], [1_000_000, -10, 'Bonus']] },
  { name: 'Emergency fund', target: 25_000_000, saved: 4_000_000, icon: 'ShieldCheck', color: '#22C55E', days: null, contributions: [[4_000_000, -60, 'Transfer']] },
] as const;

export async function seedDemoData(userId: string) {
  const profile = await db.one<{ has_demo_data: boolean }>('select has_demo_data from profiles where id = $1', [userId]);
  if (!profile) throw AppError.notFound('Account');
  if (profile.has_demo_data) throw AppError.conflict('Demo data is already loaded');

  const cats = await db.query<{ id: string; slug: string }>('select id, slug from categories where user_id = $1 and not archived', [userId]);
  const bySlug = new Map(cats.map((c) => [c.slug, c.id]));
  const today = todayInZone();

  const seen = new Map<string, number>();
  const txRows = buildDemoDrafts(today)
    .filter((d) => bySlug.has(d.slug))
    .map((d) => {
      const key = `${d.type}|${d.rupees}|${d.day}|${d.description}`;
      const occurrence = seen.get(key) ?? 0;
      seen.set(key, occurrence + 1);
      return [
        userId, d.type, d.rupees * 100, d.day, d.description, d.merchant ?? null, bySlug.get(d.slug), d.method,
        fingerprintOf({ type: d.type, amountMinor: d.rupees * 100, date: d.day, text: d.description, occurrence }), true,
      ];
    });

  const month = monthOf(today);
  const budgetPlan: [string | null, number][] = [[null, 45000], ['food-dining', 8000], ['groceries', 7000], ['transport', 4000], ['shopping', 6000]];

  await withTx(async (tx) => {
    await insertRows(tx, 'transactions', ['user_id', 'type', 'amount_minor', 'date', 'description', 'merchant_name', 'category_id', 'payment_method', 'fingerprint', 'is_demo'], txRows);

    for (const [slug, rupees] of budgetPlan) {
      const categoryId = slug ? bySlug.get(slug) : null;
      if (slug && !categoryId) continue;
      await tx.query(
        'insert into budgets (user_id, month, category_id, limit_minor, alert_threshold_pct, is_demo) values ($1, $2, $3, $4, 80, true) on conflict do nothing',
        [userId, month, categoryId ?? null, rupees * 100],
      );
    }

    for (const g of GOALS) {
      const row = await tx.one<{ id: string }>(
        `insert into savings_goals (user_id, name, target_minor, saved_minor, target_date, icon, color, is_demo)
         values ($1, $2, $3, $4, $5, $6, $7, true) returning id`,
        [userId, g.name, g.target, g.saved, g.days === null ? null : addDays(today, g.days), g.icon, g.color],
      );
      for (const [amount, offset, note] of g.contributions) {
        await tx.query('insert into goal_contributions (goal_id, user_id, amount_minor, date, note) values ($1, $2, $3, $4, $5)', [row!.id, userId, amount, addDays(today, offset), note]);
      }
    }
    await tx.query('update profiles set has_demo_data = true where id = $1', [userId]);
  });
  return { transactions: txRows.length, days: daysBetween(addDays(today, -89), today) + 1 };
}

export async function removeDemoData(userId: string) {
  return withTx(async (tx) => {
    const t = await tx.query<{ id: string }>('delete from transactions where user_id = $1 and is_demo returning id', [userId]);
    const b = await tx.query<{ id: string }>('delete from budgets where user_id = $1 and is_demo returning id', [userId]);
    const g = await tx.query<{ id: string }>('delete from savings_goals where user_id = $1 and is_demo returning id', [userId]); // contributions cascade
    await tx.query('update profiles set has_demo_data = false where id = $1', [userId]);
    return { transactions: t.length, budgets: b.length, goals: g.length };
  });
}
