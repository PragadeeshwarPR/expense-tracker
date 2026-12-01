import { addMonths, dayToDate, todayInZone, type Granularity } from '@expense-tracker/shared';

export const today = () => todayInZone();
export const currentMonth = () => todayInZone().slice(0, 7);
export { addMonths };

const fmt = (opts: Intl.DateTimeFormatOptions, day: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...opts }).format(dayToDate(day));

export const formatDayLong = (day: string) => fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, day);
export const formatDayShort = (day: string) => fmt({ day: 'numeric', month: 'short' }, day);
export const formatDayWithYear = (day: string) => fmt({ day: 'numeric', month: 'short', year: 'numeric' }, day);
export const formatMonthLong = (month: string) => fmt({ month: 'long', year: 'numeric' }, `${month}-01`);
export const formatMonthShort = (month: string) => fmt({ month: 'short' }, `${month}-01`);

export function formatBucket(bucket: string, g: Granularity): string {
  switch (g) {
    case 'day':
      return fmt({ day: 'numeric', month: 'short' }, bucket);
    case 'week':
      return fmt({ day: 'numeric', month: 'short' }, bucket);
    case 'month':
      return fmt({ month: 'short', year: '2-digit' }, bucket);
    case 'year':
      return bucket.slice(0, 4);
  }
}

export function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return formatDayWithYear(iso.slice(0, 10));
}
