import { describe, expect, it } from 'vitest';

import { formatMoney, parseAmount, parseUserAmount } from './money';

describe('parseAmount', () => {
  it.each([
    ['1234', 123400, false],
    ['1,234.5', 123450, false],
    ['1,23,456.78', 12345678, false],
    ['₹ 500', 50000, false],
    ['Rs. 99.00', 9900, false],
    ['INR 10', 1000, false],
    ['(1,200.00)', 120000, true],
    ['-45', 4500, true],
    ['45.00 Dr', 4500, true],
    ['45.00 CR', 4500, false],
    ['.5', 50, false],
    ['0.01', 1, false],
  ])('parses %s', (input, minor, negative) => {
    expect(parseAmount(input)).toEqual({ minor, negative });
  });

  it.each(['', 'abc', '1.234', '1,,000', ',100', '100,', '12.3.4', '1e5', '--5', '₹'])('rejects %j', (input) => {
    expect(parseAmount(input)).toBeNull();
  });

  it('never uses float arithmetic (0.1 + 0.2 style errors)', () => {
    expect(parseAmount('0.29')?.minor).toBe(29);
    expect(parseAmount('1.15')?.minor).toBe(115);
    expect(parseAmount('4.35')?.minor).toBe(435);
  });
});

describe('parseUserAmount', () => {
  it('rejects zero and negatives', () => {
    expect(parseUserAmount('0')).toBeNull();
    expect(parseUserAmount('-5')).toBeNull();
    expect(parseUserAmount('12.50')).toBe(1250);
  });
});

describe('formatMoney', () => {
  it('uses Indian digit grouping', () => {
    expect(formatMoney(12345678)).toBe('₹1,23,456.78');
  });
  it('supports compact lakh / crore notation', () => {
    expect(formatMoney(15000000, { compact: true })).toBe('₹1.5L');
    expect(formatMoney(12300000000, { compact: true })).toBe('₹12.3Cr');
  });
  it('can trim zero paise', () => {
    expect(formatMoney(50000, { trimZeroPaise: true })).toBe('₹500');
    expect(formatMoney(50050, { trimZeroPaise: true })).toBe('₹500.50');
  });
});
