import {
  dateToDay,
  dayToDate,
  type Paginated,
  type TransactionCreateInput,
  type TransactionDTO,
  type TransactionListQuery,
  type TransactionUpdateInput,
} from '@expense-tracker/shared';
import { createHash } from 'node:crypto';
import { Types, type QueryFilter } from 'mongoose';

import { AppError } from '../../lib/errors';
import { requireCategory } from '../categories/service';
import { Transaction, type TransactionDoc } from './model';

export function toTransactionDTO(t: TransactionDoc): TransactionDTO {
  return {
    id: String(t._id),
    type: t.type as TransactionDTO['type'],
    amountMinor: t.amountMinor,
    currency: t.currency ?? 'INR',
    date: dateToDay(t.date),
    description: t.description,
    ...(t.merchant?.name ? { merchantName: t.merchant.name } : {}),
    categoryId: String(t.categoryId),
    paymentMethod: (t.paymentMethod ?? 'other') as TransactionDTO['paymentMethod'],
    ...(t.notes ? { notes: t.notes } : {}),
    tags: t.tags,
    source: {
      adapter: (t.source?.adapter ?? 'manual') as TransactionDTO['source']['adapter'],
      ...(t.source?.importId ? { importId: String(t.source.importId) } : {}),
    },
    isDemo: !!t.isDemo,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Stable identity of a transaction's economic content, used for duplicate detection. */
export function fingerprintOf(parts: { type: string; amountMinor: number; date: string; text: string; reference?: string; occurrence?: number }) {
  const norm = parts.text.toLowerCase().replace(/\s+/g, ' ').trim();
  return createHash('sha256')
    .update([parts.type, parts.amountMinor, parts.date, norm, parts.reference ?? '', parts.occurrence ?? 0].join('|'))
    .digest('hex')
    .slice(0, 32);
}

export function buildFilter(userId: Types.ObjectId, q: Partial<TransactionListQuery>): QueryFilter<TransactionDoc> {
  const filter: Record<string, unknown> = { userId };
  if (q.type) filter.type = q.type;
  // Cast explicitly: this filter is also used in aggregation $match stages, which do not auto-cast ids.
  if (q.categoryId) filter.categoryId = new Types.ObjectId(q.categoryId);
  if (q.paymentMethod) filter.paymentMethod = q.paymentMethod;
  if (q.source) filter['source.adapter'] = q.source;
  if (q.from || q.to) {
    filter.date = {
      ...(q.from ? { $gte: dayToDate(q.from) } : {}),
      ...(q.to ? { $lte: dayToDate(q.to) } : {}),
    };
  }
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ description: rx }, { 'merchant.name': rx }, { notes: rx }, { tags: rx }];
  }
  return filter as QueryFilter<TransactionDoc>;
}

const SORTS = {
  date_desc: { date: -1, _id: -1 },
  date_asc: { date: 1, _id: 1 },
  amount_desc: { amountMinor: -1, _id: -1 },
  amount_asc: { amountMinor: 1, _id: 1 },
} as const;

export async function listTransactions(userId: Types.ObjectId, q: TransactionListQuery): Promise<Paginated<TransactionDTO> & { totals: { incomeMinor: number; expenseMinor: number } }> {
  const filter = buildFilter(userId, q);
  const [docs, total, sums] = await Promise.all([
    Transaction.find(filter).sort(SORTS[q.sort]).skip((q.page - 1) * q.limit).limit(q.limit),
    Transaction.countDocuments(filter),
    Transaction.aggregate<{ _id: string; total: number }>([
      { $match: filter },
      { $group: { _id: '$type', total: { $sum: '$amountMinor' } } },
    ]),
  ]);
  const sum = (t: string) => sums.find((s) => s._id === t)?.total ?? 0;
  return {
    items: docs.map(toTransactionDTO),
    page: q.page,
    limit: q.limit,
    total,
    totals: { incomeMinor: sum('income'), expenseMinor: sum('expense') },
  };
}

export async function getTransaction(userId: Types.ObjectId, id: string) {
  const t = await Transaction.findOne({ _id: id, userId });
  if (!t) throw AppError.notFound('Transaction');
  return t;
}

export async function createTransaction(userId: Types.ObjectId, input: TransactionCreateInput) {
  await requireCategory(userId, input.categoryId, input.type);
  return Transaction.create({
    userId,
    type: input.type,
    amountMinor: input.amountMinor,
    date: dayToDate(input.date),
    description: input.description,
    categoryId: input.categoryId,
    paymentMethod: input.paymentMethod,
    ...(input.merchantName ? { merchant: { name: input.merchantName } } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    tags: input.tags ?? [],
    source: { adapter: 'manual' },
    categorisation: { method: 'user', confidence: 1 },
    fingerprint: fingerprintOf({ type: input.type, amountMinor: input.amountMinor, date: input.date, text: input.description }),
  });
}

export async function updateTransaction(userId: Types.ObjectId, id: string, input: TransactionUpdateInput) {
  const t = await getTransaction(userId, id);
  const nextType = input.type ?? t.type;
  if (input.categoryId || input.type) {
    await requireCategory(userId, input.categoryId ?? String(t.categoryId), nextType);
  }
  if (input.type !== undefined) t.type = input.type;
  if (input.amountMinor !== undefined) t.amountMinor = input.amountMinor;
  if (input.date !== undefined) t.date = dayToDate(input.date);
  if (input.description !== undefined) t.description = input.description;
  if (input.categoryId !== undefined) t.categoryId = input.categoryId as unknown as typeof t.categoryId;
  if (input.paymentMethod !== undefined) t.paymentMethod = input.paymentMethod;
  if (input.merchantName !== undefined) t.set('merchant.name', input.merchantName || undefined);
  if (input.notes !== undefined) t.notes = input.notes || undefined;
  if (input.tags !== undefined) t.tags = input.tags;
  if (input.categoryId !== undefined) t.categorisation = { method: 'user', confidence: 1 };
  t.fingerprint = fingerprintOf({ type: t.type, amountMinor: t.amountMinor, date: dateToDay(t.date), text: t.description });
  // Editing makes it the user's own data, not demo data.
  t.isDemo = false;
  await t.save();
  return t;
}

export async function deleteTransaction(userId: Types.ObjectId, id: string) {
  const res = await Transaction.deleteOne({ _id: id, userId });
  if (res.deletedCount === 0) throw AppError.notFound('Transaction');
}
