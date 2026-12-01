import { z } from 'zod';

import { THEMES, TRANSACTION_TYPES } from '../enums';
import { amountMinorSchema, isoDateSchema, monthSchema, objectIdSchema } from './common';

const trimmed = (max: number) => z.string().trim().max(max);

// ── User / preferences ───────────────────────────────────────────────────
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'] as const;

export const notificationPrefsSchema = z.object({
  budgetAlerts: z.boolean(),
  goalMilestones: z.boolean(),
  importComplete: z.boolean(),
  weeklySummary: z.boolean(),
});

export const preferencesSchema = z.object({
  theme: z.enum(THEMES),
  currency: z.enum(CURRENCIES),
  notifications: notificationPrefsSchema,
});

export const profileUpdateSchema = z
  .object({
    displayName: trimmed(80).min(1).optional(),
    preferences: z
      .object({
        theme: z.enum(THEMES).optional(),
        currency: z.enum(CURRENCIES).optional(),
        notifications: notificationPrefsSchema.partial().optional(),
      })
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type UserDTO = {
  id: string;
  email: string;
  displayName: string;
  photoURL?: string;
  preferences: z.infer<typeof preferencesSchema>;
  hasDemoData: boolean;
  createdAt: string;
};

// ── Categories ───────────────────────────────────────────────────────────
const categoryShape = z.object({
  name: trimmed(40).min(1),
  kind: z.enum(TRANSACTION_TYPES),
  icon: trimmed(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  keywords: z.array(trimmed(40).min(1)).max(30),
});
export const categoryCreateSchema = categoryShape.extend({
  icon: trimmed(40).default('Tag'),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#737373'),
  keywords: z.array(trimmed(40).min(1)).max(30).default([]),
});
export const categoryUpdateSchema = categoryShape.omit({ kind: true }).partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type CategoryDTO = {
  id: string;
  slug: string;
  name: string;
  kind: (typeof TRANSACTION_TYPES)[number];
  icon: string;
  color: string;
  keywords: string[];
  isDefault: boolean;
};

// ── Budgets ──────────────────────────────────────────────────────────────
export const budgetCreateSchema = z.object({
  month: monthSchema,
  /** Omit / null for the overall monthly budget. */
  categoryId: objectIdSchema.nullish(),
  limitMinor: amountMinorSchema,
  alertThresholdPct: z.int().min(1).max(100).default(80),
});
export const budgetUpdateSchema = z
  .object({ limitMinor: amountMinorSchema, alertThresholdPct: z.int().min(1).max(100) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export const budgetMonthQuerySchema = z.object({ month: monthSchema });
export const budgetCopySchema = z.object({ fromMonth: monthSchema, toMonth: monthSchema });

export type BudgetState = 'ok' | 'warning' | 'exceeded';
export type BudgetStatusDTO = {
  id: string;
  month: string;
  categoryId: string | null;
  limitMinor: number;
  alertThresholdPct: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
  state: BudgetState;
  isDemo: boolean;
};

// ── Savings goals ────────────────────────────────────────────────────────
export const goalCreateSchema = z.object({
  name: trimmed(60).min(1),
  targetMinor: amountMinorSchema,
  targetDate: isoDateSchema.optional(),
  icon: trimmed(40).default('PiggyBank'),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#FACC15'),
});
export const goalUpdateSchema = z
  .object({
    name: trimmed(60).min(1),
    targetMinor: amountMinorSchema,
    targetDate: isoDateSchema.nullable(),
    status: z.enum(['active', 'archived']),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export const contributionCreateSchema = z.object({
  amountMinor: amountMinorSchema,
  date: isoDateSchema,
  note: trimmed(200).optional(),
});

export type GoalDTO = {
  id: string;
  name: string;
  targetMinor: number;
  savedMinor: number;
  percentComplete: number;
  targetDate?: string;
  icon: string;
  color: string;
  status: 'active' | 'completed' | 'archived';
  isDemo: boolean;
  contributions: { id: string; amountMinor: number; date: string; note?: string }[];
};

// ── Notifications ────────────────────────────────────────────────────────
export type NotificationDTO = {
  id: string;
  type: 'budget_threshold' | 'budget_exceeded' | 'goal_milestone' | 'import_complete' | 'system';
  title: string;
  body: string;
  readAt?: string;
  createdAt: string;
};

// ── Analytics ────────────────────────────────────────────────────────────
export const analyticsRangeSchema = z.object({
  from: isoDateSchema,
  to: isoDateSchema,
  granularity: z.enum(['day', 'week', 'month', 'year']).default('month'),
});
export type Granularity = z.infer<typeof analyticsRangeSchema>['granularity'];

export type SeriesPoint = { bucket: string; incomeMinor: number; expenseMinor: number };
export type CategoryTotalDTO = {
  categoryId: string;
  totalMinor: number;
  count: number;
  previousMinor: number;
};

export type DashboardDTO = {
  month: string;
  totals: { incomeMinor: number; expenseMinor: number; netMinor: number };
  allTime: { incomeMinor: number; expenseMinor: number; savedInGoalsMinor: number; balanceMinor: number };
  monthlySeries: SeriesPoint[];
  categories: CategoryTotalDTO[];
  recent: import('./transaction').TransactionDTO[];
  budgets: BudgetStatusDTO[];
  goals: GoalDTO[];
  hasDemoData: boolean;
  transactionCount: number;
};

// ── Assistant ────────────────────────────────────────────────────────────
export const assistantMessageSchema = z.object({ content: trimmed(1000).min(1) });
export type AssistantMessageDTO = { role: 'user' | 'assistant'; content: string; createdAt: string };
export type ConversationSummaryDTO = { id: string; title: string; updatedAt: string };
export type ConversationDTO = ConversationSummaryDTO & { messages: AssistantMessageDTO[] };

// ── Imports ──────────────────────────────────────────────────────────────
export const importRowUpdateSchema = z
  .object({
    include: z.boolean(),
    categoryId: objectIdSchema,
    description: trimmed(200).min(1),
    type: z.enum(TRANSACTION_TYPES),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export const importRowsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  filter: z.enum(['all', 'duplicates', 'excluded', 'issues']).default('all'),
});

export type ImportStatus = 'staged' | 'committing' | 'committed' | 'discarded';
export type ImportDTO = {
  id: string;
  adapter: 'csv' | 'pdf';
  parserId: string;
  fileName: string;
  status: ImportStatus;
  period?: { from: string; to: string };
  stats: { total: number; duplicates: number; invalid: number; included: number; committed: number };
  previouslyImported: boolean;
  createdAt: string;
  committedAt?: string;
};
export type ImportRowDTO = {
  id: string;
  rowIndex: number;
  type: (typeof TRANSACTION_TYPES)[number];
  amountMinor: number;
  date: string;
  description: string;
  merchantName?: string;
  categoryId: string;
  paymentMethod: string;
  categorisation: { method: string; confidence: number };
  duplicate?: { kind: 'exact' | 'possible'; transactionId: string };
  include: boolean;
  issues: string[];
  raw: string;
};
