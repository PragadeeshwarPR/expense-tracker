import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const goalSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    targetMinor: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    /** Denormalised sum of contributions, updated atomically with them. */
    savedMinor: { type: Number, default: 0, min: 0 },
    targetDate: { type: Date },
    icon: { type: String, default: 'PiggyBank', maxlength: 40 },
    color: { type: String, default: '#FACC15', match: /^#[0-9a-f]{6}$/i },
    status: { type: String, enum: ['active', 'completed', 'archived'], default: 'active' },
    contributions: {
      type: [
        new Schema({
          amountMinor: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
          date: { type: Date, required: true },
          note: { type: String, trim: true, maxlength: 200 },
        }),
      ],
      default: [],
    },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
goalSchema.index({ userId: 1, status: 1 });

export type GoalDoc = HydratedDocument<InferSchemaType<typeof goalSchema>>;
export const Goal = model('SavingsGoal', goalSchema);
