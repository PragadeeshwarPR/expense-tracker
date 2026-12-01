import { formatMoney, type FormatMoneyOptions } from '@expense-tracker/shared';
import { useCallback } from 'react';

import { useMe } from '@/features/settings/api';

/** Formats paise using the signed-in user's currency preference (display only — no conversion). */
export function useMoney() {
  const { data } = useMe();
  const currency = data?.preferences.currency ?? 'INR';
  return useCallback((minor: number, opts: Omit<FormatMoneyOptions, 'currency'> = {}) => formatMoney(minor, { ...opts, currency }), [currency]);
}
