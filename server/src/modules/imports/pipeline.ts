import { addDays, dayToDate, dateToDay, todayInZone, type PaymentMethod } from '@expense-tracker/shared';
import { createHash } from 'node:crypto';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { Transaction } from '../transactions/model';
import { fingerprintOf } from '../transactions/service';
import { buildCategoriserContext, categorise } from './categorise';
import { parseNarration } from './merchant';
import { Import, ImportRow } from './model';
import { parseCsvStatement } from './parsers/csv';
import { parsePdfStatement } from './parsers/pdf';
import { type ParseResult, StatementError } from './types';

export const MAX_ROWS = 5000;
const LARGE_AMOUNT_MINOR = 10_000_000_00; // ₹1 crore

export type StageInput = {
  userId: Types.ObjectId;
  adapter: 'csv' | 'pdf';
  fileName: string;
  buffer: Buffer;
  pdfPassword?: string | undefined;
};

/** Source adapter → parser. Adding a bank-specific parser means returning a ParseResult here. */
export async function extract(adapter: 'csv' | 'pdf', buffer: Buffer, pdfPassword?: string): Promise<ParseResult> {
  try {
    if (adapter === 'pdf') return await parsePdfStatement(buffer, pdfPassword);
    return parseCsvStatement(decodeText(buffer));
  } catch (err) {
    if (err instanceof StatementError) throw new AppError(422, err.code, err.message);
    throw err;
  }
}

/** UTF-8 first; many bank exports are Windows-1252, so fall back instead of showing mojibake. */
export function decodeText(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/**
 * Parses a statement, normalises every row, matches merchants, categorises, flags duplicates and
 * stores the result as a STAGED import. Nothing touches `transactions` until the user approves.
 */
export async function stageStatement(input: StageInput) {
  const parsed = await extract(input.adapter, input.buffer, input.pdfPassword);

  if (parsed.transactions.length === 0) {
    throw new AppError(422, 'NO_TRANSACTIONS_FOUND', 'No transactions were found in this file. Check that it is a bank statement with a transaction table.', {
      skipped: parsed.skipped.slice(0, 5),
    });
  }
  if (parsed.transactions.length > MAX_ROWS) {
    throw new AppError(422, 'TOO_MANY_ROWS', `This statement has more than ${MAX_ROWS} transactions. Import it in smaller date ranges.`);
  }

  const { userId } = input;
  const fileSha256 = createHash('sha256').update(input.buffer).digest('hex');
  const previously = await Import.exists({ userId, fileSha256, status: 'committed' });
  const ctx = await buildCategoriserContext(userId);
  const today = todayInZone();

  // Fingerprints (with an occurrence counter so two genuinely identical rows stay distinct).
  const seen = new Map<string, number>();
  const rows = parsed.transactions.map((t, rowIndex) => {
    const info = parseNarration(t.narration);
    const choice = categorise(ctx, { type: t.type, merchantName: info.merchantName, narration: t.narration });
    const baseKey = `${t.type}|${t.amountMinor}|${t.date}|${t.narration}|${t.reference ?? ''}`;
    const occurrence = seen.get(baseKey) ?? 0;
    seen.set(baseKey, occurrence + 1);
    const fingerprint = fingerprintOf({ type: t.type, amountMinor: t.amountMinor, date: t.date, text: t.narration, ...(t.reference ? { reference: t.reference } : {}), occurrence });

    const issues: string[] = [];
    let include = true;
    if (t.date > today) {
      issues.push('Date is in the future');
      include = false;
    }
    if (t.amountMinor >= LARGE_AMOUNT_MINOR) issues.push('Unusually large amount — please check');
    if (choice.method === 'none') issues.push('Could not categorise automatically');

    const description = (info.merchantName ?? t.narration).slice(0, 200);
    return {
      rowIndex,
      type: t.type,
      amountMinor: t.amountMinor,
      date: dayToDate(t.date),
      day: t.date,
      description,
      merchantName: info.merchantName,
      rawNarration: t.narration.slice(0, 500),
      rawLine: t.rawLine.slice(0, 1000),
      categoryId: choice.categoryId,
      paymentMethod: info.method as PaymentMethod,
      categorisation: { method: choice.method, confidence: choice.confidence },
      fingerprint,
      include,
      issues,
      duplicate: undefined as { kind: 'exact' | 'possible'; transactionId: Types.ObjectId } | undefined,
    };
  });

  await markDuplicates(userId, rows);

  const days = rows.map((r) => r.day).sort();
  const imp = await Import.create({
    userId,
    adapter: input.adapter,
    parserId: parsed.parserId,
    fileName: input.fileName.slice(0, 200),
    fileSha256,
    fileSize: input.buffer.length,
    status: 'staged',
    period: { from: days[0], to: days[days.length - 1] },
    stats: {
      total: rows.length,
      duplicates: rows.filter((r) => r.duplicate).length,
      invalid: parsed.skipped.length,
      included: rows.filter((r) => r.include).length,
      committed: 0,
    },
    previouslyImported: !!previously,
  });

  await ImportRow.insertMany(rows.map(({ day: _day, ...r }) => ({ ...r, importId: imp._id, userId })));
  return { imp, parsed };
}

/** Exact = same fingerprint already stored (re-importing a file). Possible = same type & amount within ±1 day. */
async function markDuplicates(
  userId: Types.ObjectId,
  rows: { day: string; type: string; amountMinor: number; fingerprint: string; include: boolean; issues: string[]; duplicate: { kind: 'exact' | 'possible'; transactionId: Types.ObjectId } | undefined }[],
) {
  const fps = rows.map((r) => r.fingerprint);
  const exact = await Transaction.find({ userId, fingerprint: { $in: fps } }, { fingerprint: 1 }).lean();
  const exactMap = new Map(exact.map((e) => [e.fingerprint, e._id]));

  const days = rows.map((r) => r.day).sort();
  const near = await Transaction.find(
    {
      userId,
      amountMinor: { $in: [...new Set(rows.map((r) => r.amountMinor))] },
      date: { $gte: dayToDate(addDays(days[0]!, -1)), $lte: dayToDate(addDays(days[days.length - 1]!, 1)) },
    },
    { type: 1, amountMinor: 1, date: 1 },
  ).lean();
  const nearMap = new Map<string, { id: Types.ObjectId; day: string }[]>();
  for (const n of near) {
    const k = `${n.type}|${n.amountMinor}`;
    nearMap.set(k, [...(nearMap.get(k) ?? []), { id: n._id, day: dateToDay(n.date) }]);
  }

  for (const r of rows) {
    const ex = exactMap.get(r.fingerprint);
    if (ex) {
      r.duplicate = { kind: 'exact', transactionId: ex };
      r.include = false;
      r.issues.push('Already in your transactions');
      continue;
    }
    const cand = (nearMap.get(`${r.type}|${r.amountMinor}`) ?? []).find(
      (c) => c.day === r.day || c.day === addDays(r.day, -1) || c.day === addDays(r.day, 1),
    );
    if (cand) {
      r.duplicate = { kind: 'possible', transactionId: cand.id };
      r.include = false;
      r.issues.push('Looks like a transaction you already have (same amount, within a day)');
    }
  }
}
