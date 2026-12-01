import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const categorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    slug: { type: String, required: true, trim: true, maxlength: 60 },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    kind: { type: String, enum: ['expense', 'income'], required: true },
    icon: { type: String, default: 'Tag', maxlength: 40 },
    color: { type: String, default: '#737373', match: /^#[0-9a-f]{6}$/i },
    keywords: { type: [String], default: [] },
    isDefault: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true },
);
categorySchema.index({ userId: 1, kind: 1, slug: 1 }, { unique: true });

export type CategoryDoc = HydratedDocument<InferSchemaType<typeof categorySchema>>;
export const Category = model('Category', categorySchema);
