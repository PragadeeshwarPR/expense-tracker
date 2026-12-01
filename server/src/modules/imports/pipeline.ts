import { addDays, todayInZone, type PaymentMethod } from '@expense-tracker/shared';
import { createHash } from 'node:crypto';

import { db, insertRows, withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { fingerprintOf } from '../transactions/service';
import { buildCategoriserContext, categorise } from './categorise';
import { parseNarration } from './merchant';
import type { ImportRow } from './service';
import { parseCsvStatement } from './parsers/csv';
import { parsePdfStatement } from './parsers/pdf';
import { type ParseResult, StatementError } from './types';

export const MAX_ROWS = 5000;
const LARGE_AMOUNT_MINOR = 10_000_000_00; // ₹1 crore
const STAGED_RETENTION_DAYS = 7;

export type StageInput = {
  userId: string;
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

type StagedRow = {
  rowIndex: number;
  type: 'expense' | 'income';
  amountMinor: number;
  day: string;
  description: string;
  merchantName: string | undefined;
  rawNarration: string;
  rawLine: string;
  categoryId: string;
  paymentMethod: PaymentMethod;
  categorisation: { method: string; confidence: number };
  fingerprint: string;
  include: boolean;
  issues: string[];
  duplicate: { kind: 'exact' | 'possible'; transactionId: string } | undefined;
};

/**
 * Parses a statement, normalises every row, matches merchants, categorises, flags duplicates and
 * stores the result as a STAGED import. Nothing touches `transactions` until the user approves.
 */
export async function stageStatement(input: StageInput): Promise<{ imp: ImportRow; parsed: ParseResult }> {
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
  const [previously, ctx] = await Promise.all([
    db.one('select 1 from imports where user_id = $1 and file_sha256 = $2 and status = \'committed\' limit 1', [userId, fileSha256]),
    buildCategoriserContext(userId),
    // Housekeeping: abandoned previews are dropped after a week (rows cascade).
    db.query(`delete from imports where user_id = $1 and status = 'staged' and created_at < now() - make_interval(days => ${STAGED_RETENTION_DAYS})`, [userId]),
  ]);
  const today = todayInZone();

  // Fingerprints (with an occurrence counter so two genuinely identical rows stay distinct).
  const seen = new Map<string, number>();
  const rows: StagedRow[] = parsed.transactions.map((t, rowIndex) => {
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

    return {
      rowIndex,
      type: t.type,
      amountMinor: t.amountMinor,
      day: t.date,
      description: (info.merchantName ?? t.narration).slice(0, 200),
      merchantName: info.merchantName,
      rawNarration: t.narration.slice(0, 500),
      rawLine: t.rawLine.slice(0, 1000),
      categoryId: choice.categoryId,
      paymentMethod: info.method,
      categorisation: { method: choice.method, confidence: choice.confidence },
      fingerprint,
      include,
      issues,
      duplicate: undefined,
    };
  });

  await markDuplicates(userId, rows);

  const days = rows.map((r) => r.day).sort();
  const imp = await withTx(async (tx) => {
    const created = await tx.one<ImportRow>(
      `insert into imports (user_id, adapter, parser_id, file_name, file_sha256, file_size, status, period_from, period_to,
                            stats_total, stats_duplicates, stats_invalid, stats_included, previously_imported)
       values ($1, $2, $3, $4, $5, $6, 'staged', $7, $8, $9, $10, $11, $12, $13) returning *`,
      [
        userId, input.adapter, parsed.parserId, input.fileName.slice(0, 200), fileSha256, input.buffer.length, days[0], days[days.length - 1],
        rows.length, rows.filter((r) => r.duplicate).length, parsed.skipped.length, rows.filter((r) => r.include).length, previously !== null,
      ],
    );
    await insertRows(
      tx,
      'import_rows',
      ['import_id', 'user_id', 'row_index', 'type', 'amount_minor', 'date', 'description', 'merchant_name', 'raw_narration', 'raw_line', 'category_id', 'payment_method',
        'categorisation_method', 'categorisation_confidence', 'fingerprint', 'duplicate_kind', 'duplicate_transaction_id', 'include', 'issues'],
      rows.map((r) => [
        created!.id, userId, r.rowIndex, r.type, r.amountMinor, r.day, r.description, r.merchantName ?? null, r.rawNarration, r.rawLine, r.categoryId, r.paymentMethod,
        r.categorisation.method, r.categorisation.confidence, r.fingerprint, r.duplicate?.kind ?? null, r.duplicate?.transactionId ?? null, r.include, r.issues,
      ]),
      250,
    );
    return created!;
  });
  return { imp, parsed };
}

/** Exact = same fingerprint already stored (re-importing a file). Possible = same type & amount within ±1 day. */
async function markDuplicates(userId: string, rows: StagedRow[]) {
  const exact = await db.query<{ id: string; fingerprint: string }>('select id, fingerprint from transactions where user_id = $1 and fingerprint = any($2::text[])', [
    userId,
    rows.map((r) => r.fingerprint),
  ]);
  const exactMap = new Map(exact.map((e) => [e.fingerprint, e.id]));

  const days = rows.map((r) => r.day).sort();
  const near = await db.query<{ id: string; type: string; amount_minor: number; date: string }>(
    'select id, type, amount_minor, date from transactions where user_id = $1 and amount_minor = any($2::bigint[]) and date between $3 and $4',
    [userId, [...new Set(rows.map((r) => r.amountMinor))], addDays(days[0]!, -1), addDays(days[days.length - 1]!, 1)],
  );
  const nearMap = new Map<string, { id: string; day: string }[]>();
  for (const n of near) {
    const k = `${n.type}|${n.amount_minor}`;
    nearMap.set(k, [...(nearMap.get(k) ?? []), { id: n.id, day: n.date }]);
  }

  for (const r of rows) {
    const ex = exactMap.get(r.fingerprint);
    if (ex) {
      r.duplicate = { kind: 'exact', transactionId: ex };
      r.include = false;
      r.issues.push('Already in your transactions');
      continue;
    }
    const cand = (nearMap.get(`${r.type}|${r.amountMinor}`) ?? []).find((c) => c.day === r.day || c.day === addDays(r.day, -1) || c.day === addDays(r.day, 1));
    if (cand) {
      r.duplicate = { kind: 'possible', transactionId: cand.id };
      r.include = false;
      r.issues.push('Looks like a transaction you already have (same amount, within a day)');
    }
  }
}
