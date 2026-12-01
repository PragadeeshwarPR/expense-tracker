import { describe, expect, it } from 'vitest';

import { cleanMerchantName, parseNarration } from './merchant';
import { detectBankHint, mapColumns, parseCsvStatement } from './parsers/csv';
import { parseStatementDate } from './parsers/dates';
import { buildLines, parseLines, parsePdfStatement } from './parsers/pdf';
import { StatementError } from './types';
import { AXIS_AMOUNT_CSV, HDFC_CSV, makeStatementPdf, PDF_ROWS, SBI_CSV, SIGNED_CSV, WRAPPED_CSV } from './fixtures';

describe('parseStatementDate', () => {
  it.each([
    ['01/11/2024', '2024-11-01'], ['1-2-24', '2024-02-01'], ['31.12.2023', '2023-12-31'], ['2024-11-05', '2024-11-05'],
    ['01 Nov 2024', '2024-11-01'], ['05-Sep-24', '2024-09-05'], ['5 Sept 2024', '2024-09-05'], ['02/11/2024 10:15:00', '2024-11-02'],
  ])('parses %s', (input, expected) => expect(parseStatementDate(input)).toBe(expected));

  it('reads numeric dates day-first', () => expect(parseStatementDate('03/04/2024')).toBe('2024-04-03'));

  it.each(['', 'abc', '31/02/2024', '13/13/2024', '1,250.00', '412345678901', '00/00/0000', '5 Foo 2024'])('rejects %j', (input) =>
    expect(parseStatementDate(input)).toBeNull());
});

describe('parseNarration', () => {
  it.each([
    ['UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-412345678901-ORDER', 'Swiggy', 'upi'],
    ['UPI/DR/412345678911/ZOMATO/YESB/zomato@ybl/Pay', 'Zomato', 'upi'],
    ['TO TRANSFER-UPI/CR/412345678912/RAHUL KUMAR/SBIN/rahul@sbi/x', 'Rahul Kumar', 'upi'],
    ['NEFT CR-HDFC0000001-ACME TECHNOLOGIES PVT LTD-SALARY', 'Acme Technologies Pvt Ltd', 'bank_transfer'],
    ['IMPS-412345678901-JOHN DOE-HDFC-xxxx', 'John Doe', 'bank_transfer'],
    ['POS 4012XXXXXXXX1234 AMAZON PAY INDIA', 'Amazon', 'card'],
    ['ECOM PUR/FLIPKART INTERNET', 'Flipkart', 'card'],
    ['ATM WDL 4012XXXXXXXX1234 BANGALORE', 'ATM withdrawal', 'cash'],
    ['INT.PD 01-10-2024 TO 31-10-2024', 'Bank interest', 'bank_transfer'],
  ])('%s', (narration, merchant, method) => {
    expect(parseNarration(narration)).toEqual({ merchantName: merchant, method });
  });

  it('falls back gracefully for unknown narrations', () => {
    expect(parseNarration('CHQ DEP 123456')).toEqual({ method: 'cheque' });
    expect(parseNarration('RANDOM SHOP').method).toBe('other');
    expect(cleanMerchantName('   ')).toBeUndefined();
    expect(cleanMerchantName('a')).toBeUndefined();
  });
});

describe('CSV parsing', () => {
  it('maps columns by synonyms and skips preamble', () => {
    expect(mapColumns(['Date', 'Narration', 'Withdrawal Amt.', 'Deposit Amt.'])).toMatchObject({ date: 0, narration: 1, debit: 2, credit: 3 });
    expect(mapColumns(['Foo', 'Bar'])).toBeNull();
    expect(mapColumns(['Date', 'Narration'])).toBeNull(); // no amounts
    expect(detectBankHint(['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt'])).toBe('HDFC-style');
  });

  it('parses an HDFC-style statement with account preamble', () => {
    const r = parseCsvStatement(HDFC_CSV);
    expect(r.parserId).toBe('csv:generic');
    expect(r.bankHint).toBe('HDFC-style');
    expect(r.transactions).toHaveLength(7);
    expect(r.transactions[0]).toMatchObject({ date: '2024-11-01', type: 'expense', amountMinor: 125000, balanceMinor: 9875000 });
    expect(r.transactions[1]).toMatchObject({ type: 'income', amountMinor: 8500000 });
    expect(r.transactions[2]).toMatchObject({ amountMinor: 249950 });
    expect(r.transactions[6]).toMatchObject({ type: 'income', amountMinor: 11275 });
    expect(r.skipped).toEqual([]);
  });

  it('parses SBI-style day-month-name dates and quoted cells', () => {
    const r = parseCsvStatement(SBI_CSV);
    expect(r.transactions.map((t) => [t.date, t.type, t.amountMinor])).toEqual([
      ['2024-11-01', 'expense', 64000], ['2024-11-03', 'income', 120000], ['2024-11-04', 'income', 6000000],
    ]);
  });

  it('parses a single Amount column with a DR/CR flag', () => {
    const r = parseCsvStatement(AXIS_AMOUNT_CSV);
    expect(r.transactions.map((t) => [t.type, t.amountMinor])).toEqual([['expense', 180000], ['income', 4000000]]);
  });

  it('treats signed amounts as expense (negative) / income (positive) and ISO dates', () => {
    const r = parseCsvStatement(SIGNED_CSV);
    expect(r.transactions.map((t) => [t.date, t.type, t.amountMinor])).toEqual([['2024-12-01', 'expense', 64900], ['2024-12-02', 'income', 129900]]);
  });

  it('joins wrapped narrations onto the previous transaction', () => {
    const r = parseCsvStatement(WRAPPED_CSV);
    expect(r.transactions).toHaveLength(2);
    expect(r.transactions[0]!.narration).toBe('UPI-MAKEMYTRIP INDIA PVT LTD-FLIGHT BOOKING');
  });

  it('copes with BOM, CRLF and semicolon-free edge cases, and reports unusable rows instead of guessing', () => {
    const text = '﻿Date,Narration,Debit,Credit\r\n01/01/2025,Good,100.00,\r\nnot a date,Bad,5.00,\r\n02/01/2025,Both,5.00,6.00\r\n03/01/2025,None,,\r\n';
    const r = parseCsvStatement(text);
    expect(r.transactions).toHaveLength(1);
    expect(r.skipped.map((s) => s.reason)).toEqual(['No valid date', 'Both debit and credit have a value', 'No amount']);
  });

  it('throws a helpful error for files that are not statements', () => {
    expect(() => parseCsvStatement('name,age\nbob,5\n')).toThrow(StatementError);
    expect(() => parseCsvStatement('')).toThrow(/transaction table/);
  });
});

describe('PDF parsing', () => {
  it('extracts transactions from a positioned table, using column positions for debit vs credit', async () => {
    const pdf = await makeStatementPdf(PDF_ROWS);
    const r = await parsePdfStatement(pdf);
    expect(r.parserId).toBe('pdf:table');
    expect(r.transactions).toHaveLength(4);
    expect(r.transactions.map((t) => [t.date, t.type, t.amountMinor])).toEqual([
      ['2024-11-01', 'expense', 125000], ['2024-11-02', 'income', 8500000], ['2024-11-03', 'expense', 249950], ['2024-11-05', 'expense', 31200],
    ]);
    expect(r.transactions[0]!.balanceMinor).toBe(9875000);
    // wrapped narration line is joined; footer ("Closing Balance …") is not
    expect(r.transactions[1]!.narration).toContain('NOV 2024');
    expect(r.transactions[3]!.narration).not.toMatch(/closing/i);
  });

  it('continues across pages and repeated headers', async () => {
    const r = await parsePdfStatement(await makeStatementPdf(PDF_ROWS, { extraPage: true }));
    expect(r.transactions).toHaveLength(4);
  });

  it('without a header it follows the running balance, and never guesses a row it cannot classify', () => {
    const cell = (text: string, x: number) => ({ text, x0: x, x1: x + text.length * 4 });
    const lines = [
      [cell('01/11/2024', 30), cell('OPENING SALARY', 90), cell('50,000.00', 400), cell('50,000.00', 480)],
      [cell('02/11/2024', 30), cell('GROCERY', 90), cell('1,000.00', 400), cell('49,000.00', 480)],
    ];
    const r = parseLines(lines);
    // Row 1 has no previous balance to compare with → reported as skipped, not guessed.
    expect(r.skipped).toEqual([{ line: expect.stringContaining('OPENING SALARY'), reason: 'Could not tell debit from credit' }]);
    // Row 2: balance fell from 50,000 to 49,000 → expense.
    expect(r.transactions.map((t) => [t.type, t.amountMinor])).toEqual([['expense', 100000]]);
  });

  it('rejects non-PDF bytes and PDFs without text', async () => {
    await expect(parsePdfStatement(new TextEncoder().encode('not a pdf'))).rejects.toMatchObject({ code: 'PDF_UNREADABLE' });
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.addPage();
    await expect(parsePdfStatement(await doc.save())).rejects.toMatchObject({ code: 'PDF_NO_TEXT' });
  });

  it('groups text items into lines and cells', () => {
    const lines = buildLines([
      { str: '01/11/2024', x: 30, y: 700, width: 40 },
      { str: 'SWIGGY', x: 90, y: 700.5, width: 30 },
      { str: 'ORDER', x: 123, y: 700, width: 25 },
      { str: '1,250.00', x: 330, y: 700, width: 35 },
      { str: 'next', x: 30, y: 680, width: 15 },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.map((c) => c.text)).toEqual(['01/11/2024', 'SWIGGY ORDER', '1,250.00']);
  });
});
