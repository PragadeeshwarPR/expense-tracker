import { z } from 'zod';

import { MAX_AMOUNT_MINOR } from '../money';

/** Record ids are UUIDs (Postgres `gen_random_uuid()`). */
export const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');

/** Calendar date as YYYY-MM-DD (the user's local day — no time component). */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Invalid calendar date');

/** Month as YYYY-MM. */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

/** Positive amount in paise. */
export const amountMinorSchema = z.int().positive().max(MAX_AMOUNT_MINOR);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type ApiErrorBody = {
  error: { code: string; message: string; details?: unknown };
};

export type Paginated<T> = {
  items: T[];
  page: number;
  limit: number;
  total: number;
};
