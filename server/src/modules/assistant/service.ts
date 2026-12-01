import type { AssistantMessageDTO, ConversationDTO, ConversationSummaryDTO } from '@expense-tracker/shared';
import { todayInZone } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { EngineError, type ChatEngine } from './engine';
import { AIConversation, type ConversationDoc } from './model';
import { buildTools, systemPrompt } from './tools';

/** Only the most recent turns go to the model, bounding cost and keeping answers focused. */
const HISTORY_TURNS = 12;

export function toSummary(c: Pick<ConversationDoc, '_id' | 'title' | 'updatedAt'>): ConversationSummaryDTO {
  return { id: String(c._id), title: c.title ?? 'New chat', updatedAt: c.updatedAt.toISOString() };
}
export function toConversationDTO(c: ConversationDoc): ConversationDTO {
  return {
    ...toSummary(c),
    messages: c.messages.map((m): AssistantMessageDTO => ({ role: m.role as 'user' | 'assistant', content: m.content, createdAt: m.createdAt.toISOString() })),
  };
}

export const listConversations = (userId: Types.ObjectId) => AIConversation.find({ userId }, { messages: 0 }).sort({ updatedAt: -1 }).limit(30);

export const createConversation = (userId: Types.ObjectId) => AIConversation.create({ userId });

export async function getConversation(userId: Types.ObjectId, id: string) {
  const c = await AIConversation.findOne({ _id: id, userId });
  if (!c) throw AppError.notFound('Conversation');
  return c;
}

export async function deleteConversation(userId: Types.ObjectId, id: string) {
  const r = await AIConversation.deleteOne({ _id: id, userId });
  if (r.deletedCount === 0) throw AppError.notFound('Conversation');
}

export async function sendMessage(userId: Types.ObjectId, id: string, content: string, engine: ChatEngine | undefined) {
  if (!engine) {
    throw new AppError(503, 'ASSISTANT_NOT_CONFIGURED', 'The AI assistant is not enabled on this server (GEMINI_API_KEY is not set).');
  }
  const convo = await getConversation(userId, id);

  const history = [...convo.messages.slice(-HISTORY_TURNS).map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })), { role: 'user' as const, content }];
  let answer: string;
  try {
    answer = await engine.run({ system: systemPrompt(todayInZone()), history, tools: buildTools(userId) });
  } catch (err) {
    if (err instanceof EngineError) {
      throw new AppError(err.kind === 'rate_limited' ? 429 : 502, err.kind === 'rate_limited' ? 'ASSISTANT_BUSY' : 'ASSISTANT_FAILED', err.message);
    }
    throw err;
  }

  // Persist only after a successful answer, so a failed call doesn't leave an orphaned question.
  convo.messages.push({ role: 'user', content, createdAt: new Date() }, { role: 'assistant', content: answer, createdAt: new Date() });
  if (convo.messages.length === 2) convo.title = content.slice(0, 60);
  await convo.save();
  return convo;
}
