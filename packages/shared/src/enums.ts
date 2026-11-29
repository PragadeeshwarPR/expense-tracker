export const TRANSACTION_TYPES = ['expense', 'income'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const PAYMENT_METHODS = [
  'upi',
  'card',
  'netbanking',
  'cash',
  'wallet',
  'bank_transfer',
  'cheque',
  'other',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Net banking',
  cash: 'Cash',
  wallet: 'Wallet',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  other: 'Other',
};

/**
 * Where a transaction came from. Future adapters are listed so the schema is stable,
 * but they are disabled until policy / regulatory requirements are met.
 */
export const SOURCE_ADAPTERS = ['manual', 'csv', 'pdf', 'android_notification', 'account_aggregator'] as const;
export type SourceAdapterId = (typeof SOURCE_ADAPTERS)[number];

export const CATEGORISATION_METHODS = ['user', 'rule', 'history', 'ai', 'none'] as const;
export type CategorisationMethod = (typeof CATEGORISATION_METHODS)[number];

export const THEMES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEMES)[number];
