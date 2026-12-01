import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const budgetSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    /** null = overall budget for the month. */
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    limitMinor: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    alertThresholdPct: { type: Number, default: 80, min: 1, max: 100 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
budgetSchema.index({ userId: 1, month: 1, categoryId: 1 }, { unique: true });

export type BudgetDoc = HydratedDocument<InferSchemaType<typeof budgetSchema>>;
export const Budget = model('Budget', budgetSchema);
