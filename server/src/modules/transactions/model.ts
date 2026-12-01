import { PAYMENT_METHODS, SOURCE_ADAPTERS, TRANSACTION_TYPES } from '@expense-tracker/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const transactionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: TRANSACTION_TYPES, required: true },
    amountMinor: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    currency: { type: String, default: 'INR' },
    /** UTC midnight of the calendar day (see shared/dates.ts). */
    date: { type: Date, required: true },
    description: { type: String, required: true, trim: true, maxlength: 200 },
    merchant: {
      raw: { type: String, maxlength: 500 },
      name: { type: String, trim: true, maxlength: 120 },
    },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, default: 'other' },
    notes: { type: String, trim: true, maxlength: 1000 },
    tags: { type: [String], default: [] },
    source: {
      adapter: { type: String, enum: SOURCE_ADAPTERS, default: 'manual' },
      importId: { type: Schema.Types.ObjectId, ref: 'Import' },
      externalRef: { type: String, maxlength: 100 },
    },
    fingerprint: { type: String },
    categorisation: {
      method: { type: String, enum: ['user', 'rule', 'history', 'ai', 'none'], default: 'user' },
      confidence: { type: Number, min: 0, max: 1, default: 1 },
    },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
transactionSchema.index({ userId: 1, date: -1 });
transactionSchema.index({ userId: 1, categoryId: 1, date: -1 });
transactionSchema.index({ userId: 1, paymentMethod: 1, date: -1 });
transactionSchema.index({ userId: 1, fingerprint: 1 });
transactionSchema.index({ userId: 1, isDemo: 1 });

export type TransactionDoc = HydratedDocument<InferSchemaType<typeof transactionSchema>>;
export const Transaction = model('Transaction', transactionSchema);
