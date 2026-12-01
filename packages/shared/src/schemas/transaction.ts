import { z } from 'zod';

import { PAYMENT_METHODS, SOURCE_ADAPTERS, TRANSACTION_TYPES } from '../enums';
import { amountMinorSchema, isoDateSchema, objectIdSchema, paginationQuerySchema } from './common';

const trimmed = (max: number) => z.string().trim().max(max);

/** Default-free shape: PATCH schemas derive from this so `.partial()` can't inject defaults. */
const transactionShape = z.object({
  type: z.enum(TRANSACTION_TYPES),
  amountMinor: amountMinorSchema,
  date: isoDateSchema,
  description: trimmed(200).min(1, 'Description is required'),
  categoryId: objectIdSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  merchantName: trimmed(120).optional(),
  notes: trimmed(1000).optional(),
  tags: z.array(trimmed(30).min(1)).max(10).optional(),
});

export const transactionCreateSchema = transactionShape.extend({ paymentMethod: z.enum(PAYMENT_METHODS).default('upi') });
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>;

export const transactionUpdateSchema = transactionShape
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type TransactionUpdateInput = z.infer<typeof transactionUpdateSchema>;

export const transactionListQuerySchema = paginationQuerySchema.extend({
  q: trimmed(100).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  categoryId: objectIdSchema.optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  source: z.enum(SOURCE_ADAPTERS).optional(),
  sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']).default('date_desc'),
});
export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;

/** Shape returned by the API. */
export type TransactionDTO = {
  id: string;
  type: (typeof TRANSACTION_TYPES)[number];
  amountMinor: number;
  currency: string;
  date: string; // YYYY-MM-DD
  description: string;
  merchantName?: string;
  categoryId: string;
  paymentMethod: (typeof PAYMENT_METHODS)[number];
  notes?: string;
  tags: string[];
  source: { adapter: (typeof SOURCE_ADAPTERS)[number]; importId?: string };
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
};
