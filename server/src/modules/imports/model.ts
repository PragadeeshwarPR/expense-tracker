import { PAYMENT_METHODS, TRANSACTION_TYPES } from '@expense-tracker/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const importSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    adapter: { type: String, enum: ['csv', 'pdf'], required: true },
    parserId: { type: String, required: true },
    fileName: { type: String, required: true, maxlength: 200 },
    fileSha256: { type: String, required: true },
    fileSize: { type: Number, required: true },
    status: { type: String, enum: ['staged', 'committing', 'committed', 'discarded'], default: 'staged' },
    period: { from: String, to: String },
    stats: {
      total: { type: Number, default: 0 },
      duplicates: { type: Number, default: 0 },
      invalid: { type: Number, default: 0 },
      included: { type: Number, default: 0 },
      committed: { type: Number, default: 0 },
    },
    previouslyImported: { type: Boolean, default: false },
    committedAt: { type: Date },
  },
  { timestamps: true },
);
importSchema.index({ userId: 1, createdAt: -1 });
importSchema.index({ userId: 1, fileSha256: 1 });

export type ImportDoc = HydratedDocument<InferSchemaType<typeof importSchema>>;
export const Import = model('Import', importSchema);

const importRowSchema = new Schema({
  importId: { type: Schema.Types.ObjectId, ref: 'Import', required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  rowIndex: { type: Number, required: true },
  type: { type: String, enum: TRANSACTION_TYPES, required: true },
  amountMinor: { type: Number, required: true },
  date: { type: Date, required: true },
  description: { type: String, required: true, maxlength: 200 },
  merchantName: { type: String, maxlength: 120 },
  rawNarration: { type: String, maxlength: 500 },
  rawLine: { type: String, maxlength: 1000 },
  categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
  paymentMethod: { type: String, enum: PAYMENT_METHODS, default: 'other' },
  categorisation: {
    method: { type: String, default: 'none' },
    confidence: { type: Number, default: 0 },
  },
  fingerprint: { type: String, required: true },
  duplicate: {
    kind: { type: String, enum: ['exact', 'possible'] },
    transactionId: { type: Schema.Types.ObjectId, ref: 'Transaction' },
  },
  include: { type: Boolean, default: true },
  issues: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now },
});
importRowSchema.index({ importId: 1, rowIndex: 1 });
importRowSchema.index({ userId: 1 });
// Uncommitted staging rows disappear after a week.
importRowSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

export type ImportRowDoc = HydratedDocument<InferSchemaType<typeof importRowSchema>>;
export const ImportRow = model('ImportRow', importRowSchema);
