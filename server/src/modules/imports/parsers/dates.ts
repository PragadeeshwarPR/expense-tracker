const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function valid(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

/**
 * Parses the date formats used by Indian bank statements into YYYY-MM-DD.
 * Numeric dates are always read DAY-first (dd/mm/yyyy), as Indian banks write them.
 * Returns null for anything that isn't clearly a date, so amounts and references are never mistaken for one.
 */
export function parseStatementDate(input: string): string | null {
  const s = input.trim();
  if (!s) return null;

  let m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?:[\sT].*)?$/.exec(s);
  if (m) return valid(year(m[3]!), Number(m[2]), Number(m[1]));

  m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[\sT].*)?$/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));

  m = /^(\d{1,2})[\s\-/]([A-Za-z]{3,9})[\s\-/,]+(\d{4}|\d{2})(?:[\sT].*)?$/.exec(s);
  if (m) {
    const mon = MONTHS[m[2]!.slice(0, m[2]!.toLowerCase().startsWith('sept') ? 4 : 3).toLowerCase()];
    return mon ? valid(year(m[3]!), mon, Number(m[1])) : null;
  }
  return null;
}
