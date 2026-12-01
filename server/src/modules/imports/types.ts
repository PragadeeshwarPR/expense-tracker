import type { TransactionType } from '@expense-tracker/shared';

/** One transaction as read from a statement, before categorisation. Common shape for ALL adapters. */
export type RawTransaction = {
  /** YYYY-MM-DD */
  date: string;
  narration: string;
  amountMinor: number;
  type: TransactionType;
  balanceMinor?: number;
  reference?: string;
  /** Original line / cells, kept for audit and shown in the preview. */
  rawLine: string;
};

export type SkippedLine = { line: string; reason: string };

export type ParseResult = {
  /** Which parser produced this, e.g. "csv:generic" or "pdf:table". */
  parserId: string;
  /** Best-effort bank label from the layout, for display only. */
  bankHint?: string;
  transactions: RawTransaction[];
  skipped: SkippedLine[];
};

export class StatementError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'StatementError';
  }
}
