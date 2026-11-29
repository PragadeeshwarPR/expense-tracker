import { DEFAULT_CURRENCY, DEFAULT_LOCALE } from './brand';

/**
 * All money is handled as integer minor units (paise for INR) to avoid floating-point errors.
 * ₹1,234.50 === 123450 paise.
 */
export type Minor = number;

/** Sanity cap: ₹10,000 crore (1e13 paise) — well inside Number.MAX_SAFE_INTEGER. */
export const MAX_AMOUNT_MINOR = 10_000_000_000_000;

export function isValidMinor(value: unknown): value is Minor {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT_MINOR;
}

/**
 * Parses a human/statement amount string into paise without using floats.
 * Accepts "1234", "1,234.5", "1,23,456.78", "₹ 500", "INR 99.00", "(1,200.00)", "-45", "45.00 Dr".
 * Returns `{ minor, negative }` or `null` when the input is not a valid amount.
 * More than 2 decimal places is rejected rather than silently rounded.
 */
export function parseAmount(input: string): { minor: Minor; negative: boolean } | null {
  let s = input.trim();
  if (!s) return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  const drCr = /\s*(dr|cr)\.?$/i.exec(s);
  if (drCr) {
    if (drCr[1]!.toLowerCase() === 'dr') negative = true;
    s = s.slice(0, drCr.index).trim();
  }
  s = s.replace(/^(₹|rs\.?|inr)\s*/i, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  s = s.replace(/^(₹|rs\.?|inr)\s*/i, '');

  // Grouping commas must sit between digits; strip them, then validate strictly.
  if (/,,|^,|,\.|,$/.test(s)) return null;
  s = s.replace(/(?<=\d),(?=\d)/g, '');

  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s) ?? /^()\.(\d{1,2})$/.exec(s);
  if (!m) return null;
  const rupees = m[1] ? Number(m[1]) : 0;
  const paise = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  const minor = rupees * 100 + paise;
  if (!isValidMinor(minor)) return null;
  return { minor, negative };
}

/** Parses a positive amount entered by a user (no sign allowed). */
export function parseUserAmount(input: string): Minor | null {
  const r = parseAmount(input);
  if (!r || r.negative || r.minor === 0) return null;
  return r.minor;
}

export function toMajor(minor: Minor): number {
  return minor / 100;
}

const formatters = new Map<string, Intl.NumberFormat>();
function getFormatter(key: string, factory: () => Intl.NumberFormat) {
  let f = formatters.get(key);
  if (!f) {
    f = factory();
    formatters.set(key, f);
  }
  return f;
}

export type FormatMoneyOptions = {
  currency?: string;
  locale?: string;
  /** Compact Indian notation: ₹1.5L, ₹12.3Cr */
  compact?: boolean;
  /** Hide paise when the amount is a whole number of rupees. */
  trimZeroPaise?: boolean;
};

export function formatMoney(minor: Minor, opts: FormatMoneyOptions = {}): string {
  const currency = opts.currency ?? DEFAULT_CURRENCY;
  const locale = opts.locale ?? DEFAULT_LOCALE;
  const whole = minor % 100 === 0;
  const fraction = opts.compact ? 1 : opts.trimZeroPaise && whole ? 0 : 2;
  const key = `${locale}|${currency}|${opts.compact ? 'c' : 's'}|${fraction}`;
  const f = getFormatter(
    key,
    () =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        notation: opts.compact ? 'compact' : 'standard',
        minimumFractionDigits: opts.compact ? 0 : fraction,
        maximumFractionDigits: fraction,
      }),
  );
  return f.format(minor / 100);
}
