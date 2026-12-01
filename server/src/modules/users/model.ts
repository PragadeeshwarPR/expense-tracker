import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    firebaseUid: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    displayName: { type: String, trim: true, maxlength: 80, default: '' },
    photoURL: { type: String, maxlength: 2048 },
    preferences: {
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
      currency: { type: String, enum: ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'], default: 'INR' },
      notifications: {
        budgetAlerts: { type: Boolean, default: true },
        goalMilestones: { type: Boolean, default: true },
        importComplete: { type: Boolean, default: true },
        weeklySummary: { type: Boolean, default: false },
      },
    },
    categoriesSeeded: { type: Boolean, default: false },
    hasDemoData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const User = model('User', userSchema);
