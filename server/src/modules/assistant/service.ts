import type { AssistantMessageDTO, ConversationDTO, ConversationSummaryDTO } from '@expense-tracker/shared';
import { todayInZone } from '@expense-tracker/shared';

import { db, withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { EngineError, type ChatEngine } from './engine';
import { buildTools, systemPrompt } from './tools';

/** Only the most recent turns go to the model, bounding cost and keeping answers focused. */
const HISTORY_TURNS = 12;

type ConversationRow = { id: string; title: string; updated_at: Date };
type MessageRow = { role: 'user' | 'assistant'; content: string; created_at: Date };

export const toSummary = (c: ConversationRow): ConversationSummaryDTO => ({ id: c.id, title: c.title, updatedAt: c.updated_at.toISOString() });

function toConversationDTO(c: ConversationRow, messages: MessageRow[]): ConversationDTO {
  return { ...toSummary(c), messages: messages.map((m): AssistantMessageDTO => ({ role: m.role, content: m.content, createdAt: m.created_at.toISOString() })) };
}

export async function listConversations(userId: string): Promise<ConversationSummaryDTO[]> {
  const rows = await db.query<ConversationRow>('select id, title, updated_at from assistant_conversations where user_id = $1 order by updated_at desc, id limit 30', [userId]);
  return rows.map(toSummary);
}

export async function createConversation(userId: string): Promise<ConversationDTO> {
  const row = await db.one<ConversationRow>('insert into assistant_conversations (user_id) values ($1) returning id, title, updated_at', [userId]);
  return toConversationDTO(row!, []);
}

export async function getConversation(userId: string, id: string): Promise<ConversationDTO> {
  const c = await db.one<ConversationRow>('select id, title, updated_at from assistant_conversations where id = $1 and user_id = $2', [id, userId]);
  if (!c) throw AppError.notFound('Conversation');
  const messages = await db.query<MessageRow>('select role, content, created_at from assistant_messages where conversation_id = $1 and user_id = $2 order by id', [id, userId]);
  return toConversationDTO(c, messages);
}

export async function deleteConversation(userId: string, id: string): Promise<void> {
  const r = await db.query<{ id: string }>('delete from assistant_conversations where id = $1 and user_id = $2 returning id', [id, userId]);
  if (r.length === 0) throw AppError.notFound('Conversation');
}

export async function sendMessage(userId: string, id: string, content: string, engine: ChatEngine | undefined): Promise<ConversationDTO> {
  if (!engine) {
    throw new AppError(503, 'ASSISTANT_NOT_CONFIGURED', 'The AI assistant is not enabled on this server (GEMINI_API_KEY is not set).');
  }
  const convo = await getConversation(userId, id);

  const history = [...convo.messages.slice(-HISTORY_TURNS).map((m) => ({ role: m.role, content: m.content })), { role: 'user' as const, content }];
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
  await withTx(async (tx) => {
    await tx.query('insert into assistant_messages (conversation_id, user_id, role, content) values ($1, $2, $3, $4), ($1, $2, $5, $6)', [id, userId, 'user', content, 'assistant', answer]);
    await tx.query('update assistant_conversations set title = case when $3 then $4 else title end, updated_at = now() where id = $1 and user_id = $2', [
      id, userId, convo.messages.length === 0, content.slice(0, 60),
    ]);
  });
  return getConversation(userId, id);
}
