import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const conversationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, default: 'New chat', maxlength: 80 },
    messages: {
      type: [
        new Schema({
          role: { type: String, enum: ['user', 'assistant'], required: true },
          content: { type: String, required: true, maxlength: 8000 },
          createdAt: { type: Date, default: Date.now },
        }),
      ],
      default: [],
    },
  },
  { timestamps: true },
);
conversationSchema.index({ userId: 1, updatedAt: -1 });

export type ConversationDoc = HydratedDocument<InferSchemaType<typeof conversationSchema>>;
export const AIConversation = model('AIConversation', conversationSchema);
