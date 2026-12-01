import type { ImportDTO, ImportRowDTO } from '@expense-tracker/shared';

import { db, withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { requireCategory } from '../categories/service';
import { notify } from '../notifications/service';
import { onTransactionChanged } from '../notifications/triggers';

export type ImportRow = {
  id: string;
  adapter: ImportDTO['adapter'];
  parser_id: string;
  file_name: string;
  status: ImportDTO['status'];
  period_from: string | null;
  period_to: string | null;
  stats_total: number;
  stats_duplicates: number;
  stats_invalid: number;
  stats_included: number;
  stats_committed: number;
  previously_imported: boolean;
  committed_at: Date | null;
  created_at: Date;
};

export type ImportRowRecord = {
  id: string;
  row_index: number;
  type: ImportRowDTO['type'];
  amount_minor: number;
  date: string;
  description: string;
  merchant_name: string | null;
  raw_narration: string | null;
  raw_line: string | null;
  category_id: string;
  payment_method: string;
  categorisation_method: string;
  categorisation_confidence: number;
  duplicate_kind: 'exact' | 'possible' | null;
  duplicate_transaction_id: string | null;
  include: boolean;
  issues: string[];
};

export function toImportDTO(i: ImportRow): ImportDTO {
  return {
    id: i.id,
    adapter: i.adapter,
    parserId: i.parser_id,
    fileName: i.file_name,
    status: i.status,
    ...(i.period_from && i.period_to ? { period: { from: i.period_from, to: i.period_to } } : {}),
    stats: { total: i.stats_total, duplicates: i.stats_duplicates, invalid: i.stats_invalid, included: i.stats_included, committed: i.stats_committed },
    previouslyImported: i.previously_imported,
    createdAt: i.created_at.toISOString(),
    ...(i.committed_at ? { committedAt: i.committed_at.toISOString() } : {}),
  };
}

export function toRowDTO(r: ImportRowRecord): ImportRowDTO {
  return {
    id: r.id,
    rowIndex: r.row_index,
    type: r.type,
    amountMinor: r.amount_minor,
    date: r.date,
    description: r.description,
    ...(r.merchant_name ? { merchantName: r.merchant_name } : {}),
    categoryId: r.category_id,
    paymentMethod: r.payment_method,
    categorisation: { method: r.categorisation_method, confidence: r.categorisation_confidence },
    ...(r.duplicate_kind && r.duplicate_transaction_id ? { duplicate: { kind: r.duplicate_kind, transactionId: r.duplicate_transaction_id } } : {}),
    include: r.include,
    issues: r.issues,
    raw: r.raw_line ?? r.raw_narration ?? '',
  };
}

export async function getImport(userId: string, id: string): Promise<ImportRow> {
  const imp = await db.one<ImportRow>("select * from imports where id = $1 and user_id = $2 and status <> 'discarded'", [id, userId]);
  if (!imp) throw AppError.notFound('Import');
  return imp;
}

export async function listRows(userId: string, importId: string, q: { page: number; limit: number; filter: 'all' | 'duplicates' | 'excluded' | 'issues' }) {
  await getImport(userId, importId);
  const extra = { all: '', duplicates: 'and duplicate_kind is not null', excluded: 'and not include', issues: 'and cardinality(issues) > 0' }[q.filter];
  const [rows, total] = await Promise.all([
    db.query<ImportRowRecord>(`select * from import_rows where import_id = $1 and user_id = $2 ${extra} order by row_index limit ${q.limit} offset ${(q.page - 1) * q.limit}`, [importId, userId]),
    db.one<{ n: number }>(`select count(*)::int as n from import_rows where import_id = $1 and user_id = $2 ${extra}`, [importId, userId]),
  ]);
  return { items: rows.map(toRowDTO), page: q.page, limit: q.limit, total: total?.n ?? 0 };
}

async function recount(importId: string) {
  await db.query('update imports set stats_included = (select count(*) from import_rows where import_id = $1 and include) where id = $1', [importId]);
}

export async function updateRow(
  userId: string,
  importId: string,
  rowId: string,
  input: { include?: boolean | undefined; categoryId?: string | undefined; description?: string | undefined; type?: 'expense' | 'income' | undefined },
): Promise<ImportRowRecord> {
  const imp = await getImport(userId, importId);
  if (imp.status !== 'staged') throw AppError.conflict('This import has already been finished');
  const row = await db.one<ImportRowRecord>('select * from import_rows where id = $1 and import_id = $2 and user_id = $3', [rowId, importId, userId]);
  if (!row) throw AppError.notFound('Row');

  const type = input.type ?? row.type;
  let categoryId = row.category_id;
  let method = row.categorisation_method;
  let confidence = row.categorisation_confidence;
  if (input.categoryId !== undefined || input.type !== undefined) {
    const cat = await requireCategory(userId, input.categoryId ?? row.category_id, type);
    categoryId = cat.id;
    method = 'user';
    confidence = 1;
  }
  const updated = await db.one<ImportRowRecord>(
    `update import_rows set type = $4, category_id = $5, categorisation_method = $6, categorisation_confidence = $7,
            description = $8, include = $9
      where id = $1 and import_id = $2 and user_id = $3 returning *`,
    [rowId, importId, userId, type, categoryId, method, confidence, input.description ?? row.description, input.include ?? row.include],
  );
  await recount(importId);
  return updated!;
}

/** Bulk include/exclude, e.g. "select all" or "include all possible duplicates". */
export async function setAllInclude(userId: string, importId: string, include: boolean, onlyDuplicates: boolean) {
  const imp = await getImport(userId, importId);
  if (imp.status !== 'staged') throw AppError.conflict('This import has already been finished');
  await db.query(`update import_rows set include = $3 where import_id = $1 and user_id = $2 ${onlyDuplicates ? 'and duplicate_kind is not null' : ''}`, [importId, userId, include]);
  await recount(importId);
}

export async function commitImport(userId: string, importId: string): Promise<{ imp: ImportRow; skippedAsDuplicates: number }> {
  // Atomic staged → committing transition: a double-click or retry can never import twice.
  const claimed = await db.one<ImportRow>("update imports set status = 'committing' where id = $1 and user_id = $2 and status = 'staged' returning *", [importId, userId]);
  if (!claimed) {
    const exists = await db.one("select 1 from imports where id = $1 and user_id = $2 and status <> 'discarded'", [importId, userId]);
    throw exists ? AppError.conflict('This import has already been committed or discarded') : AppError.notFound('Import');
  }

  try {
    const { inserted, included, imp } = await withTx(async (tx) => {
      const included = (await tx.one<{ n: number }>('select count(*)::int as n from import_rows where import_id = $1 and user_id = $2 and include', [importId, userId]))?.n ?? 0;
      // Re-check at commit time: another import may have added the same transactions meanwhile.
      const inserted = await tx.query<{ date: string }>(
        `insert into transactions
           (user_id, type, amount_minor, date, description, merchant_raw, merchant_name, category_id, payment_method,
            source_adapter, source_import_id, fingerprint, categorisation_method, categorisation_confidence)
         select r.user_id, r.type, r.amount_minor, r.date, r.description, r.raw_narration, r.merchant_name, r.category_id, r.payment_method,
                $3, r.import_id, r.fingerprint, r.categorisation_method, r.categorisation_confidence
           from import_rows r
          where r.import_id = $1 and r.user_id = $2 and r.include
            and not exists (select 1 from transactions t where t.user_id = r.user_id and t.fingerprint = r.fingerprint)
          order by r.row_index
         returning date`,
        [importId, userId, claimed.adapter],
      );
      const imp = await tx.one<ImportRow>("update imports set status = 'committed', committed_at = now(), stats_committed = $2 where id = $1 returning *", [importId, inserted.length]);
      return { inserted, included, imp: imp! };
    });

    await notify(userId, 'importComplete', {
      type: 'import_complete',
      title: 'Import complete',
      body: `${inserted.length} transaction${inserted.length === 1 ? '' : 's'} imported from ${imp.file_name}.`,
      dedupeKey: `import:${importId}`,
    });
    await onTransactionChanged(userId, inserted.map((r) => r.date));
    return { imp, skippedAsDuplicates: included - inserted.length };
  } catch (err) {
    await db.query("update imports set status = 'staged' where id = $1", [importId]);
    throw err;
  }
}

/** Throw away a staged import, or undo a committed one (removes exactly the transactions it created). */
export async function discardImport(userId: string, importId: string): Promise<{ removedTransactions: number }> {
  const imp = await db.one<ImportRow>("select * from imports where id = $1 and user_id = $2 and status in ('staged', 'committed')", [importId, userId]);
  if (!imp) throw AppError.notFound('Import');
  return withTx(async (tx) => {
    let removed = 0;
    if (imp.status === 'committed') {
      removed = (await tx.query<{ id: string }>('delete from transactions where user_id = $1 and source_import_id = $2 returning id', [userId, importId])).length;
    }
    await tx.query('delete from import_rows where import_id = $1 and user_id = $2', [importId, userId]);
    await tx.query("update imports set status = 'discarded' where id = $1 and user_id = $2", [importId, userId]);
    return { removedTransactions: removed };
  });
}

export async function listImports(userId: string): Promise<ImportDTO[]> {
  const items = await db.query<ImportRow>("select * from imports where user_id = $1 and status <> 'discarded' order by created_at desc limit 50", [userId]);
  return items.map(toImportDTO);
}
