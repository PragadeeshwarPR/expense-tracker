import type { ImportDTO, ImportRowDTO } from '@expense-tracker/shared';
import { dateToDay, formatMoney } from '@expense-tracker/shared';
import type { QueryFilter, Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { requireCategory } from '../categories/service';
import { notify } from '../notifications/service';
import { onTransactionChanged } from '../notifications/triggers';
import { Transaction } from '../transactions/model';
import { Import, ImportRow, type ImportDoc, type ImportRowDoc } from './model';

export function toImportDTO(i: ImportDoc): ImportDTO {
  return {
    id: String(i._id),
    adapter: i.adapter as ImportDTO['adapter'],
    parserId: i.parserId,
    fileName: i.fileName,
    status: i.status as ImportDTO['status'],
    ...(i.period?.from && i.period.to ? { period: { from: i.period.from, to: i.period.to } } : {}),
    stats: {
      total: i.stats?.total ?? 0,
      duplicates: i.stats?.duplicates ?? 0,
      invalid: i.stats?.invalid ?? 0,
      included: i.stats?.included ?? 0,
      committed: i.stats?.committed ?? 0,
    },
    previouslyImported: !!i.previouslyImported,
    createdAt: i.createdAt.toISOString(),
    ...(i.committedAt ? { committedAt: i.committedAt.toISOString() } : {}),
  };
}

export function toRowDTO(r: ImportRowDoc): ImportRowDTO {
  return {
    id: String(r._id),
    rowIndex: r.rowIndex,
    type: r.type as ImportRowDTO['type'],
    amountMinor: r.amountMinor,
    date: dateToDay(r.date),
    description: r.description,
    ...(r.merchantName ? { merchantName: r.merchantName } : {}),
    categoryId: String(r.categoryId),
    paymentMethod: r.paymentMethod ?? 'other',
    categorisation: { method: r.categorisation?.method ?? 'none', confidence: r.categorisation?.confidence ?? 0 },
    ...(r.duplicate?.kind && r.duplicate.transactionId ? { duplicate: { kind: r.duplicate.kind, transactionId: String(r.duplicate.transactionId) } } : {}),
    include: !!r.include,
    issues: r.issues,
    raw: r.rawLine ?? r.rawNarration ?? '',
  };
}

export async function getImport(userId: Types.ObjectId, id: string) {
  const imp = await Import.findOne({ _id: id, userId, status: { $ne: 'discarded' } });
  if (!imp) throw AppError.notFound('Import');
  return imp;
}

export async function listRows(userId: Types.ObjectId, importId: string, q: { page: number; limit: number; filter: 'all' | 'duplicates' | 'excluded' | 'issues' }) {
  await getImport(userId, importId);
  const filter: QueryFilter<ImportRowDoc> = { importId, userId };
  if (q.filter === 'duplicates') filter['duplicate.kind'] = { $exists: true };
  if (q.filter === 'excluded') filter.include = false;
  if (q.filter === 'issues') filter['issues.0'] = { $exists: true };
  const [rows, total] = await Promise.all([
    ImportRow.find(filter).sort({ rowIndex: 1 }).skip((q.page - 1) * q.limit).limit(q.limit),
    ImportRow.countDocuments(filter),
  ]);
  return { items: rows.map(toRowDTO), page: q.page, limit: q.limit, total };
}

async function recount(importId: Types.ObjectId | string) {
  const included = await ImportRow.countDocuments({ importId, include: true });
  await Import.updateOne({ _id: importId }, { $set: { 'stats.included': included } });
  return included;
}

export async function updateRow(
  userId: Types.ObjectId,
  importId: string,
  rowId: string,
  input: { include?: boolean | undefined; categoryId?: string | undefined; description?: string | undefined; type?: 'expense' | 'income' | undefined },
) {
  const imp = await getImport(userId, importId);
  if (imp.status !== 'staged') throw AppError.conflict('This import has already been finished');
  const row = await ImportRow.findOne({ _id: rowId, importId, userId });
  if (!row) throw AppError.notFound('Row');

  if (input.type !== undefined) row.type = input.type;
  if (input.categoryId !== undefined || input.type !== undefined) {
    const cat = await requireCategory(userId, input.categoryId ?? String(row.categoryId), row.type);
    row.categoryId = cat._id;
    row.categorisation = { method: 'user', confidence: 1 };
  }
  if (input.description !== undefined) row.description = input.description;
  if (input.include !== undefined) row.include = input.include;
  await row.save();
  await recount(imp._id);
  return row;
}

/** Bulk include/exclude, e.g. "include all possible duplicates". */
export async function setAllInclude(userId: Types.ObjectId, importId: string, include: boolean, onlyDuplicates: boolean) {
  const imp = await getImport(userId, importId);
  if (imp.status !== 'staged') throw AppError.conflict('This import has already been finished');
  await ImportRow.updateMany(
    { importId, userId, ...(onlyDuplicates ? { 'duplicate.kind': { $exists: true } } : {}) },
    { $set: { include } },
  );
  await recount(imp._id);
}

export async function commitImport(userId: Types.ObjectId, importId: string) {
  // Atomic staged → committing transition: a double-click or retry can never import twice.
  const imp = await Import.findOneAndUpdate({ _id: importId, userId, status: 'staged' }, { $set: { status: 'committing' } }, { returnDocument: 'after' });
  if (!imp) {
    const exists = await Import.exists({ _id: importId, userId, status: { $ne: 'discarded' } });
    throw exists ? AppError.conflict('This import has already been committed or discarded') : AppError.notFound('Import');
  }

  try {
    const rows = await ImportRow.find({ importId: imp._id, userId, include: true }).sort({ rowIndex: 1 });
    // Re-check at commit time: another import may have added the same transactions meanwhile.
    const existing = await Transaction.find({ userId, fingerprint: { $in: rows.map((r) => r.fingerprint) } }, { fingerprint: 1 }).lean();
    const taken = new Set(existing.map((e) => e.fingerprint));
    const toInsert = rows.filter((r) => !taken.has(r.fingerprint));

    await Transaction.insertMany(
      toInsert.map((r) => ({
        userId,
        type: r.type,
        amountMinor: r.amountMinor,
        date: r.date,
        description: r.description,
        merchant: { raw: r.rawNarration, ...(r.merchantName ? { name: r.merchantName } : {}) },
        categoryId: r.categoryId,
        paymentMethod: r.paymentMethod,
        source: { adapter: imp.adapter, importId: imp._id },
        fingerprint: r.fingerprint,
        categorisation: { method: r.categorisation?.method ?? 'none', confidence: r.categorisation?.confidence ?? 0 },
      })),
    );

    imp.status = 'committed';
    imp.committedAt = new Date();
    imp.set('stats.committed', toInsert.length);
    await imp.save();

    await notify(userId, 'importComplete', {
      type: 'import_complete',
      title: 'Import complete',
      body: `${toInsert.length} transaction${toInsert.length === 1 ? '' : 's'} imported from ${imp.fileName}.`,
      dedupeKey: `import:${imp._id}`,
    });
    await onTransactionChanged(userId, toInsert.map((r) => dateToDay(r.date)));
    return { imp, skippedAsDuplicates: rows.length - toInsert.length };
  } catch (err) {
    await Import.updateOne({ _id: imp._id }, { $set: { status: 'staged' } });
    throw err;
  }
}

/** Throw away a staged import, or undo a committed one (removes exactly the transactions it created). */
export async function discardImport(userId: Types.ObjectId, importId: string) {
  const imp = await Import.findOne({ _id: importId, userId, status: { $in: ['staged', 'committed'] } });
  if (!imp) throw AppError.notFound('Import');
  let removed = 0;
  if (imp.status === 'committed') {
    removed = (await Transaction.deleteMany({ userId, 'source.importId': imp._id })).deletedCount;
  }
  await ImportRow.deleteMany({ importId: imp._id, userId });
  imp.status = 'discarded';
  await imp.save();
  return { removedTransactions: removed };
}

export async function listImports(userId: Types.ObjectId) {
  const items = await Import.find({ userId, status: { $ne: 'discarded' } }).sort({ createdAt: -1 }).limit(50);
  return items.map(toImportDTO);
}

export { formatMoney };
