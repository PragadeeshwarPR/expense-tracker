import { parseAmount } from '@expense-tracker/shared';
import { extractTextItems, getDocumentProxy } from 'unpdf';

import { parseStatementDate } from './dates';
import { type ParseResult, type RawTransaction, type SkippedLine, StatementError } from '../types';

type Cell = { text: string; x0: number; x1: number };
type Line = Cell[];
type Role = 'date' | 'narration' | 'debit' | 'credit' | 'amount' | 'balance';

/** Items closer than this (in PDF points) are part of the same cell; bigger gaps start a new column cell. */
const CELL_GAP = 7;
const LINE_TOLERANCE = 2.5;

/** Money cells always carry decimals (e.g. 1,234.50) — this keeps reference numbers and day numbers out. */
const MONEY = /^\(?-?\s?[\d,]+\.\d{2}\)?(\s?(Dr|Cr)\.?)?$/i;
const FOOTER = /^(page\s+\d+|statement\s+summary|closing\s+balance|opening\s+balance|total\b|end\s+of\s+statement|this\s+is\s+a\s+computer|\*+\s*end)/i;

type RawItem = { str: string; x: number; y: number; width: number };

export function buildLines(items: RawItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; items: RawItem[] }[] = [];
  for (const it of sorted) {
    const row = rows.find((r) => Math.abs(r.y - it.y) <= LINE_TOLERANCE);
    if (row) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => {
      const cells: Cell[] = [];
      for (const it of r.items.sort((a, b) => a.x - b.x)) {
        const last = cells[cells.length - 1];
        if (last && it.x - last.x1 <= CELL_GAP) {
          const gap = it.x - last.x1;
          last.text += (gap > 0.8 ? ' ' : '') + it.str.trim();
          last.x1 = it.x + it.width;
        } else {
          cells.push({ text: it.str.trim(), x0: it.x, x1: it.x + it.width });
        }
      }
      return cells;
    });
}

const roleOf = (text: string): Role | undefined => {
  const t = text.toLowerCase();
  if (/(withdraw|debit|paid out|^dr\b)/.test(t)) return 'debit';
  if (/(deposit|credit|paid in|^cr\b)/.test(t)) return 'credit';
  if (/balance|^bal\b/.test(t)) return 'balance';
  if (/^(transaction )?amount/.test(t)) return 'amount';
  if (/(narration|description|particulars|details|remarks)/.test(t)) return 'narration';
  if (/date/.test(t)) return 'date';
  return undefined;
};

const centre = (c: Cell) => (c.x0 + c.x1) / 2;

/** Reads the column layout from header cells seen before the first transaction row. */
function headerRoles(line: Line, roles: Partial<Record<Role, number>>) {
  for (const c of line) {
    const r = roleOf(c.text);
    if (r && roles[r] === undefined && !MONEY.test(c.text)) roles[r] = centre(c);
  }
}

function nearestRole(x: number, roles: Partial<Record<Role, number>>, allowed: Role[]): Role | undefined {
  let best: Role | undefined;
  let bestDist = Infinity;
  for (const r of allowed) {
    const rx = roles[r];
    if (rx === undefined) continue;
    const d = Math.abs(rx - x);
    if (d < bestDist) [best, bestDist] = [r, d];
  }
  return best;
}

export function parseLines(lines: Line[]): ParseResult {
  const roles: Partial<Record<Role, number>> = {};
  const transactions: RawTransaction[] = [];
  const skipped: SkippedLine[] = [];
  let prev: RawTransaction | undefined;
  let prevBalance: number | undefined;
  let stopAttach = false;

  for (const line of lines) {
    const text = line.map((c) => c.text).join('  ');
    const first = line[0];
    const date = first ? parseStatementDate(first.text) : null;

    if (!date) {
      if (!prev) {
        headerRoles(line, roles);
        continue;
      }
      if (FOOTER.test(text.trim())) {
        stopAttach = true;
        continue;
      }
      const hasMoney = line.some((c) => MONEY.test(c.text));
      // Wrapped narration: text-only line directly under a transaction.
      if (!stopAttach && !hasMoney && line.length <= 3 && !roleOf(line[0]?.text ?? '')) {
        prev.narration = `${prev.narration} ${text.replace(/\s{2,}/g, ' ')}`.trim();
        prev.rawLine += ` / ${text}`;
      } else if (!hasMoney) {
        // header repeated on a new page etc. — ignore
        headerRoles(line, roles);
      }
      continue;
    }

    stopAttach = false;
    const rest = line.slice(1);
    const money = rest.filter((c) => MONEY.test(c.text));
    const narrationParts = rest.filter((c) => !MONEY.test(c.text) && parseStatementDate(c.text) === null);
    const narration = narrationParts.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim();

    if (money.length === 0) {
      // Dated line without amounts: a heading or wrapped row — treat as continuation if narrative.
      skipped.push({ line: text, reason: 'No amount on this line' });
      continue;
    }

    let debit: number | undefined;
    let credit: number | undefined;
    let balance: number | undefined;
    let amountCell: { minor: number; negative: boolean } | undefined;
    const hasColumns = roles.debit !== undefined || roles.credit !== undefined || roles.amount !== undefined;

    if (hasColumns) {
      const allowed = (['debit', 'credit', 'amount', 'balance'] as Role[]).filter((r) => roles[r] !== undefined);
      for (const c of money) {
        const a = parseAmount(c.text);
        if (!a) continue;
        const role = nearestRole(centre(c), roles, allowed);
        if (role === 'debit') debit = a.minor;
        else if (role === 'credit') credit = a.minor;
        else if (role === 'balance') balance = a.minor;
        else if (role === 'amount') amountCell = a;
      }
    } else {
      // No recognisable header: last figure is the running balance, the one before is the amount.
      const parsed = money.map((c) => parseAmount(c.text)).filter((a): a is NonNullable<typeof a> => !!a);
      if (parsed.length >= 2) {
        balance = parsed[parsed.length - 1]!.minor;
        amountCell = parsed[parsed.length - 2]!;
      } else amountCell = parsed[0];
    }

    let type: 'expense' | 'income' | undefined;
    let minor = 0;
    if (debit && !credit) [type, minor] = ['expense', debit];
    else if (credit && !debit) [type, minor] = ['income', credit];
    else if (amountCell && amountCell.minor > 0) {
      minor = amountCell.minor;
      const suffix = /(dr|cr)\.?$/i.exec(money.find((c) => MONEY.test(c.text) && parseAmount(c.text)?.minor === minor)?.text ?? '');
      if (suffix) type = suffix[1]!.toLowerCase() === 'dr' ? 'expense' : 'income';
      else if (balance !== undefined && prevBalance !== undefined) {
        // Balance went down → money left the account.
        type = balance < prevBalance ? 'expense' : 'income';
      } else if (amountCell.negative) type = 'expense';
    }

    // The running balance is a fact even when this row's direction is unknown: keep it for the next row.
    if (balance !== undefined) prevBalance = balance;
    if (!type || minor <= 0) {
      skipped.push({ line: text, reason: 'Could not tell debit from credit' });
      continue;
    }

    const txn: RawTransaction = {
      date,
      narration: narration || '(no description)',
      amountMinor: minor,
      type,
      ...(balance !== undefined ? { balanceMinor: balance } : {}),
      rawLine: text,
    };
    transactions.push(txn);
    prev = txn;
  }

  return { parserId: 'pdf:table', transactions, skipped };
}

export async function parsePdfStatement(data: Uint8Array, password?: string): Promise<ParseResult> {
  let items: RawItem[][];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data), { ...(password ? { password } : {}) });
    items = (await extractTextItems(pdf)).items;
  } catch (err) {
    const e = err as { name?: string; code?: number };
    if (e?.name === 'PasswordException') {
      throw new StatementError(
        e.code === 2 ? 'PDF_PASSWORD_INCORRECT' : 'PDF_PASSWORD_REQUIRED',
        e.code === 2 ? 'That PDF password is incorrect.' : 'This PDF is password-protected. Enter the PDF password (often your date of birth or customer ID) — it is used once, in memory, and never stored.',
      );
    }
    throw new StatementError('PDF_UNREADABLE', 'This file could not be read as a PDF.');
  }

  const chars = items.flat().reduce((n, i) => n + i.str.trim().length, 0);
  if (chars < 30) {
    throw new StatementError(
      'PDF_NO_TEXT',
      'This PDF has no readable text (it looks like a scanned image). Download the statement as CSV/Excel or a text-based PDF from your bank instead.',
    );
  }

  const result: ParseResult = { parserId: 'pdf:table', transactions: [], skipped: [] };
  const roles: ParseResult[] = [];
  // Pages are parsed together so wrapped rows and a header on page 1 apply to later pages.
  const allLines = items.flatMap((pageItems) => buildLines(pageItems));
  roles.push(parseLines(allLines));
  result.transactions = roles[0]!.transactions;
  result.skipped = roles[0]!.skipped;
  return result;
}
