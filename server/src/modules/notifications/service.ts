import type { NotificationDTO } from '@expense-tracker/shared';

import { db } from '../../lib/db';
import { AppError } from '../../lib/errors';

export type NotificationRow = {
  id: string;
  type: NotificationDTO['type'];
  title: string;
  body: string;
  read_at: Date | null;
  created_at: Date;
};

export function toNotificationDTO(n: NotificationRow): NotificationDTO {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    ...(n.read_at ? { readAt: n.read_at.toISOString() } : {}),
    createdAt: n.created_at.toISOString(),
  };
}

type PrefKey = 'budgetAlerts' | 'goalMilestones' | 'importComplete';
const PREF_COLUMN: Record<PrefKey, string> = {
  budgetAlerts: 'notify_budget_alerts',
  goalMilestones: 'notify_goal_milestones',
  importComplete: 'notify_import_complete',
};

const RETENTION_DAYS = 180;

/**
 * Creates a notification unless the user turned that kind off, or an identical one (same dedupeKey)
 * already exists — so a budget threshold alerts once per month, not on every new expense.
 */
export async function notify(
  userId: string,
  pref: PrefKey | null,
  n: { type: NotificationDTO['type']; title: string; body: string; dedupeKey: string },
): Promise<boolean> {
  if (pref) {
    const p = await db.one<{ enabled: boolean }>(`select ${PREF_COLUMN[pref]} as enabled from profiles where id = $1`, [userId]);
    if (p && p.enabled === false) return false;
  }
  const inserted = await db.one<{ id: string }>(
    `insert into notifications (user_id, type, title, body, dedupe_key) values ($1, $2, $3, $4, $5)
     on conflict (user_id, dedupe_key) do nothing returning id`,
    [userId, n.type, n.title.slice(0, 120), n.body.slice(0, 500), n.dedupeKey],
  );
  // Housekeeping: drop this user's notifications past the retention window.
  await db.query(`delete from notifications where user_id = $1 and created_at < now() - make_interval(days => ${RETENTION_DAYS})`, [userId]);
  return inserted !== null;
}

export async function listNotifications(userId: string, unreadOnly: boolean) {
  const [items, unread] = await Promise.all([
    db.query<NotificationRow>(`select * from notifications where user_id = $1 ${unreadOnly ? 'and read_at is null' : ''} order by created_at desc, id desc limit 50`, [userId]),
    db.one<{ n: number }>('select count(*)::int as n from notifications where user_id = $1 and read_at is null', [userId]),
  ]);
  return { items: items.map(toNotificationDTO), unread: unread?.n ?? 0 };
}

export async function markRead(userId: string, id: string): Promise<NotificationRow> {
  const n = await db.one<NotificationRow>('update notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2 returning *', [id, userId]);
  if (!n) throw AppError.notFound('Notification');
  return n;
}

export async function markAllRead(userId: string): Promise<void> {
  await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [userId]);
}
