import { addDays, dayToDate, todayInZone, monthOf, daysBetween } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { Budget } from '../budgets/model';
import { Category } from '../categories/model';
import { Goal } from '../goals/model';
import { Transaction } from '../transactions/model';
import { fingerprintOf } from '../transactions/service';
import { User } from '../users/model';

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
    const dow = dayToDate(d).getUTCDay();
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

export async function seedDemoData(userId: Types.ObjectId) {
  const user = await User.findById(userId);
  if (!user) throw AppError.notFound('Account');
  if (user.hasDemoData) throw AppError.conflict('Demo data is already loaded');

  const cats = await Category.find({ userId, archived: false });
  const bySlug = new Map(cats.map((c) => [c.slug, c]));
  const today = todayInZone();

  const drafts = buildDemoDrafts(today).filter((d) => bySlug.has(d.slug));
  const seen = new Map<string, number>();
  const docs = drafts.map((d) => {
    const key = `${d.type}|${d.rupees}|${d.day}|${d.description}`;
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return {
      userId,
      type: d.type,
      amountMinor: d.rupees * 100,
      date: dayToDate(d.day),
      description: d.description,
      merchant: { name: d.merchant },
      categoryId: bySlug.get(d.slug)!._id,
      paymentMethod: d.method,
      source: { adapter: 'manual' as const },
      categorisation: { method: 'user' as const, confidence: 1 },
      fingerprint: fingerprintOf({ type: d.type, amountMinor: d.rupees * 100, date: d.day, text: d.description, occurrence }),
      isDemo: true,
    };
  });
  await Transaction.insertMany(docs);

  const month = monthOf(today);
  const budgetPlan: [string | null, number][] = [[null, 45000], ['food-dining', 8000], ['groceries', 7000], ['transport', 4000], ['shopping', 6000]];
  for (const [slug, rupees] of budgetPlan) {
    const categoryId = slug ? bySlug.get(slug)?._id : null;
    if (slug && !categoryId) continue;
    await Budget.updateOne(
      { userId, month, categoryId: categoryId ?? null },
      { $setOnInsert: { limitMinor: rupees * 100, alertThresholdPct: 80, isDemo: true } },
      { upsert: true },
    );
  }

  await Goal.insertMany([
    {
      userId, name: 'Goa trip', targetMinor: 6_000_000, savedMinor: 2_500_000, icon: 'Plane', color: '#06B6D4', isDemo: true,
      targetDate: dayToDate(addDays(today, 120)),
      contributions: [
        { amountMinor: 1_500_000, date: dayToDate(addDays(today, -40)), note: 'Initial deposit' },
        { amountMinor: 1_000_000, date: dayToDate(addDays(today, -10)), note: 'Bonus' },
      ],
    },
    {
      userId, name: 'Emergency fund', targetMinor: 25_000_000, savedMinor: 4_000_000, icon: 'ShieldCheck', color: '#22C55E', isDemo: true,
      contributions: [{ amountMinor: 4_000_000, date: dayToDate(addDays(today, -60)), note: 'Transfer' }],
    },
  ]);

  user.hasDemoData = true;
  await user.save();
  return { transactions: docs.length, days: daysBetween(addDays(today, -89), today) + 1 };
}

export async function removeDemoData(userId: Types.ObjectId) {
  const [t, b, g] = await Promise.all([
    Transaction.deleteMany({ userId, isDemo: true }),
    Budget.deleteMany({ userId, isDemo: true }),
    Goal.deleteMany({ userId, isDemo: true }),
  ]);
  await User.updateOne({ _id: userId }, { hasDemoData: false });
  return { transactions: t.deletedCount, budgets: b.deletedCount, goals: g.deletedCount };
}
