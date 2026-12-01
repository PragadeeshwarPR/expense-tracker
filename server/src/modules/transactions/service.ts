import type { Paginated, TransactionCreateInput, TransactionDTO, TransactionListQuery, TransactionUpdateInput } from '@expense-tracker/shared';
import { createHash } from 'node:crypto';

import { db, escapeLike } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { requireCategory } from '../categories/service';

export type TransactionRow = {
  id: string;
  type: TransactionDTO['type'];
  amount_minor: number;
  currency: string;
  date: string;
  description: string;
  merchant_raw: string | null;
  merchant_name: string | null;
  category_id: string;
  payment_method: TransactionDTO['paymentMethod'];
  notes: string | null;
  tags: string[];
  source_adapter: TransactionDTO['source']['adapter'];
  source_import_id: string | null;
  fingerprint: string | null;
  is_demo: boolean;
  created_at: Date;
  updated_at: Date;
};

export function toTransactionDTO(t: TransactionRow): TransactionDTO {
  return {
    id: t.id,
    type: t.type,
    amountMinor: t.amount_minor,
    currency: t.currency,
    date: t.date,
    description: t.description,
    ...(t.merchant_name ? { merchantName: t.merchant_name } : {}),
    categoryId: t.category_id,
    paymentMethod: t.payment_method,
    ...(t.notes ? { notes: t.notes } : {}),
    tags: t.tags,
    source: { adapter: t.source_adapter, ...(t.source_import_id ? { importId: t.source_import_id } : {}) },
    isDemo: t.is_demo,
    createdAt: t.created_at.toISOString(),
    updatedAt: t.updated_at.toISOString(),
  };
}

/** Stable identity of a transaction's economic content, used for duplicate detection. */
export function fingerprintOf(parts: { type: string; amountMinor: number; date: string; text: string; reference?: string; occurrence?: number }) {
  const norm = parts.text.toLowerCase().replace(/\s+/g, ' ').trim();
  return createHash('sha256')
    .update([parts.type, parts.amountMinor, parts.date, norm, parts.reference ?? '', parts.occurrence ?? 0].join('|'))
    .digest('hex')
    .slice(0, 32);
}

/**
 * Builds the WHERE clause for transaction listings/aggregates. Every value goes through a bind
 * parameter; the user id is always the first condition.
 */
export function buildWhere(userId: string, q: Partial<TransactionListQuery>, alias = ''): { where: string; params: unknown[] } {
  const col = (c: string) => (alias ? `${alias}.${c}` : c);
  const params: unknown[] = [userId];
  const conds = [`${col('user_id')} = $1`];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    conds.push(sql.replace('?', `$${params.length}`));
  };
  if (q.type) add(`${col('type')} = ?`, q.type);
  if (q.categoryId) add(`${col('category_id')} = ?`, q.categoryId);
  if (q.paymentMethod) add(`${col('payment_method')} = ?`, q.paymentMethod);
  if (q.source) add(`${col('source_adapter')} = ?`, q.source);
  if (q.from) add(`${col('date')} >= ?`, q.from);
  if (q.to) add(`${col('date')} <= ?`, q.to);
  if (q.q) {
    params.push(`%${escapeLike(q.q)}%`);
    const p = `$${params.length}`;
    conds.push(
      `(${col('description')} ilike ${p} escape '\\' or ${col('merchant_name')} ilike ${p} escape '\\' or ${col('notes')} ilike ${p} escape '\\'` +
        ` or exists (select 1 from unnest(${col('tags')}) tg where tg ilike ${p} escape '\\'))`,
    );
  }
  return { where: conds.join(' and '), params };
}

const SORTS = {
  date_desc: 'date desc, created_at desc, id desc',
  date_asc: 'date asc, created_at asc, id asc',
  amount_desc: 'amount_minor desc, date desc, id desc',
  amount_asc: 'amount_minor asc, date desc, id desc',
} as const;

export async function listTransactions(userId: string, q: TransactionListQuery): Promise<Paginated<TransactionDTO> & { totals: { incomeMinor: number; expenseMinor: number } }> {
  const { where, params } = buildWhere(userId, q);
  const [rows, agg] = await Promise.all([
    db.query<TransactionRow>(`select * from transactions where ${where} order by ${SORTS[q.sort]} limit ${q.limit} offset ${(q.page - 1) * q.limit}`, params),
    db.one<{ total: number; income: number; expense: number }>(
      `select count(*)::int as total,
              coalesce(sum(amount_minor) filter (where type = 'income'), 0) as income,
              coalesce(sum(amount_minor) filter (where type = 'expense'), 0) as expense
         from transactions where ${where}`,
      params,
    ),
  ]);
  return {
    items: rows.map(toTransactionDTO),
    page: q.page,
    limit: q.limit,
    total: agg?.total ?? 0,
    totals: { incomeMinor: Number(agg?.income ?? 0), expenseMinor: Number(agg?.expense ?? 0) },
  };
}

export async function getTransaction(userId: string, id: string): Promise<TransactionRow> {
  const t = await db.one<TransactionRow>('select * from transactions where id = $1 and user_id = $2', [id, userId]);
  if (!t) throw AppError.notFound('Transaction');
  return t;
}

export async function createTransaction(userId: string, input: TransactionCreateInput): Promise<TransactionRow> {
  await requireCategory(userId, input.categoryId, input.type);
  const row = await db.one<TransactionRow>(
    `insert into transactions
       (user_id, type, amount_minor, date, description, merchant_name, category_id, payment_method, notes, tags,
        source_adapter, categorisation_method, categorisation_confidence, fingerprint)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'manual','user',1,$11)
     returning *`,
    [
      userId, input.type, input.amountMinor, input.date, input.description, input.merchantName ?? null, input.categoryId,
      input.paymentMethod, input.notes ?? null, input.tags ?? [],
      fingerprintOf({ type: input.type, amountMinor: input.amountMinor, date: input.date, text: input.description }),
    ],
  );
  return row!;
}

export async function updateTransaction(userId: string, id: string, input: TransactionUpdateInput): Promise<TransactionRow> {
  const t = await getTransaction(userId, id);
  const type = input.type ?? t.type;
  const categoryId = input.categoryId ?? t.category_id;
  if (input.categoryId || input.type) await requireCategory(userId, categoryId, type);

  const amount = input.amountMinor ?? t.amount_minor;
  const date = input.date ?? t.date;
  const description = input.description ?? t.description;
  const row = await db.one<TransactionRow>(
    `update transactions set
        type = $3, amount_minor = $4, date = $5, description = $6, category_id = $7,
        payment_method = $8, merchant_name = $9, notes = $10, tags = $11, fingerprint = $12,
        categorisation_method = case when $13 then 'user' else categorisation_method end,
        categorisation_confidence = case when $13 then 1 else categorisation_confidence end,
        is_demo = false  -- editing makes it the user's own data
      where id = $1 and user_id = $2
      returning *`,
    [
      id, userId, type, amount, date, description, categoryId, input.paymentMethod ?? t.payment_method,
      input.merchantName !== undefined ? input.merchantName || null : t.merchant_name,
      input.notes !== undefined ? input.notes || null : t.notes,
      input.tags ?? t.tags,
      fingerprintOf({ type, amountMinor: amount, date, text: description }),
      input.categoryId !== undefined,
    ],
  );
  if (!row) throw AppError.notFound('Transaction');
  return row;
}

export async function deleteTransaction(userId: string, id: string): Promise<void> {
  const res = await db.query<{ id: string }>('delete from transactions where id = $1 and user_id = $2 returning id', [id, userId]);
  if (res.length === 0) throw AppError.notFound('Transaction');
}
