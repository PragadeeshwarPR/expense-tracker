import { parseAmount } from '@expense-tracker/shared';
import Papa from 'papaparse';

import { parseStatementDate } from './dates';
import { type ParseResult, type RawTransaction, type SkippedLine, StatementError } from '../types';

type Columns = {
  date: number;
  narration: number;
  debit?: number;
  credit?: number;
  amount?: number;
  drcr?: number;
  balance?: number;
  reference?: number;
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Date column preference: the booking date beats the value date. */
const DATE_PRIORITY = [/^(transaction|txn|tran|posting|booking)\s*date/, /^date$/, /^date\b/, /value\s*d(a)?t/];

/**
 * Maps header cells to roles. Synonyms cover the header conventions commonly seen in Indian bank
 * exports (Withdrawal/Deposit, Debit/Credit, DR/CR, a single Amount with a Dr/Cr column, …).
 */
export function mapColumns(headerCells: string[]): Columns | null {
  const h = headerCells.map(norm);
  const used = new Set<number>();
  const take = (test: (c: string) => boolean): number | undefined => {
    const i = h.findIndex((c, idx) => !used.has(idx) && c !== '' && test(c));
    if (i === -1) return undefined;
    used.add(i);
    return i;
  };

  let date: number | undefined;
  for (const rx of DATE_PRIORITY) {
    date = take((c) => rx.test(c));
    if (date !== undefined) break;
  }
  const narration = take((c) => /(narration|description|particulars|remarks|details)/.test(c));
  const drcr = take((c) => /^(dr ?\/ ?cr|cr ?\/ ?dr|debit ?\/ ?credit|txn type|transaction type|type)$/.test(c));
  const debit = take((c) => /(withdrawal|debit|^dr\b|paid out|money out)/.test(c));
  const credit = take((c) => /(deposit|credit|^cr\b|paid in|money in)/.test(c));
  const amount = take((c) => /^(transaction )?amount/.test(c));
  const balance = take((c) => /(balance|^bal\b)/.test(c));
  const reference = take((c) => /(chq|cheque|ref|utr)/.test(c));

  if (date === undefined || narration === undefined) return null;
  const hasSplit = debit !== undefined && credit !== undefined;
  if (!hasSplit && amount === undefined) return null;

  return {
    date,
    narration,
    ...(debit !== undefined ? { debit } : {}),
    ...(credit !== undefined ? { credit } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(drcr !== undefined ? { drcr } : {}),
    ...(balance !== undefined ? { balance } : {}),
    ...(reference !== undefined ? { reference } : {}),
  };
}

/** Display-only hint based on header wording. Not used for parsing decisions. */
export function detectBankHint(headerCells: string[]): string | undefined {
  const h = headerCells.map(norm).join('|');
  if (h.includes('chq./ref.no.') || (h.includes('withdrawal amt') && h.includes('deposit amt'))) return 'HDFC-style';
  if (h.includes('transaction remarks')) return 'ICICI-style';
  if (h.includes('txn date') && h.includes('ref no./cheque no.')) return 'SBI-style';
  if (h.includes('chqno') && h.includes('particulars')) return 'Axis-style';
  if (h.includes('chq/ref no') && h.includes('narration')) return 'Kotak-style';
  return undefined;
}

const DEBIT_WORDS = /^(dr|d|debit|withdrawal|wdl)\.?$/i;
const CREDIT_WORDS = /^(cr|c|credit|deposit|dep)\.?$/i;

export function parseCsvStatement(text: string): ParseResult {
  const clean = text.replace(/^﻿/, '');
  const parsed = Papa.parse<string[]>(clean, { skipEmptyLines: 'greedy' });
  const rows = parsed.data.map((r) => r.map((c) => (c ?? '').toString().trim()));

  // Statements often start with account details; find the real header row.
  let headerIdx = -1;
  let cols: Columns | null = null;
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const mapped = mapColumns(rows[i]!);
    if (mapped) {
      headerIdx = i;
      cols = mapped;
      break;
    }
  }
  if (!cols || headerIdx === -1) {
    throw new StatementError(
      'UNRECOGNISED_FORMAT',
      'Could not find a transaction table. The file needs a header row with date, description and debit/credit (or amount) columns.',
    );
  }

  const transactions: RawTransaction[] = [];
  const skipped: SkippedLine[] = [];
  let prev: RawTransaction | undefined;

  for (const row of rows.slice(headerIdx + 1)) {
    const line = row.join(' | ');
    const date = parseStatementDate(row[cols.date] ?? '');
    const narration = (row[cols.narration] ?? '').replace(/\s+/g, ' ').trim();

    if (!date) {
      // A row with only narration text continues the previous transaction (wrapped description).
      const anyAmount = [cols.debit, cols.credit, cols.amount].some((i) => i !== undefined && (row[i] ?? '') !== '');
      if (prev && narration && !anyAmount && !(row[cols.date] ?? '')) {
        prev.narration = `${prev.narration} ${narration}`.trim();
        prev.rawLine += ` / ${line}`;
      } else if (row.some((c) => c !== '')) {
        skipped.push({ line, reason: 'No valid date' });
      }
      continue;
    }

    let type: 'expense' | 'income' | undefined;
    let minor = 0;

    if (cols.debit !== undefined && cols.credit !== undefined) {
      const d = parseAmount(row[cols.debit] ?? '');
      const c = parseAmount(row[cols.credit] ?? '');
      const dm = d?.minor ?? 0;
      const cm = c?.minor ?? 0;
      if (dm > 0 && cm > 0) {
        skipped.push({ line, reason: 'Both debit and credit have a value' });
        continue;
      }
      if (dm > 0) [type, minor] = ['expense', dm];
      else if (cm > 0) [type, minor] = ['income', cm];
    } else if (cols.amount !== undefined) {
      const a = parseAmount(row[cols.amount] ?? '');
      if (a && a.minor > 0) {
        minor = a.minor;
        const flag = cols.drcr !== undefined ? (row[cols.drcr] ?? '') : '';
        if (DEBIT_WORDS.test(flag)) type = 'expense';
        else if (CREDIT_WORDS.test(flag)) type = 'income';
        else type = a.negative ? 'expense' : 'income';
      }
    }

    if (!type || minor <= 0) {
      skipped.push({ line, reason: 'No amount' });
      continue;
    }

    const balance = cols.balance !== undefined ? parseAmount(row[cols.balance] ?? '') : null;
    const reference = cols.reference !== undefined ? (row[cols.reference] ?? '').replace(/\s+/g, '') : '';
    const txn: RawTransaction = {
      date,
      narration: narration || '(no description)',
      amountMinor: minor,
      type,
      ...(balance ? { balanceMinor: balance.negative ? -balance.minor : balance.minor } : {}),
      ...(reference && /\d/.test(reference) && !/^0+$/.test(reference) ? { reference } : {}),
      rawLine: line,
    };
    transactions.push(txn);
    prev = txn;
  }

  const hint = detectBankHint(rows[headerIdx]!);
  return { parserId: 'csv:generic', ...(hint ? { bankHint: hint } : {}), transactions, skipped };
}
