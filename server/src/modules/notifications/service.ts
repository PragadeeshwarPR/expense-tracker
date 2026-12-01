import type { NotificationDTO } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { User } from '../users/model';
import { Notification, type NotificationDoc } from './model';

export function toNotificationDTO(n: NotificationDoc): NotificationDTO {
  return {
    id: String(n._id),
    type: n.type as NotificationDTO['type'],
    title: n.title,
    body: n.body,
    ...(n.readAt ? { readAt: n.readAt.toISOString() } : {}),
    createdAt: n.createdAt.toISOString(),
  };
}

type PrefKey = 'budgetAlerts' | 'goalMilestones' | 'importComplete';

/**
 * Creates a notification unless the user turned that kind off, or an identical one (same dedupeKey)
 * already exists — so a budget threshold alerts once per month, not on every new expense.
 */
export async function notify(
  userId: Types.ObjectId,
  pref: PrefKey | null,
  n: { type: NotificationDTO['type']; title: string; body: string; dedupeKey: string },
): Promise<boolean> {
  if (pref) {
    const u = await User.findById(userId, { 'preferences.notifications': 1 }).lean();
    if (u && u.preferences?.notifications?.[pref] === false) return false;
  }
  try {
    await Notification.create({ userId, ...n });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

export async function listNotifications(userId: Types.ObjectId, unreadOnly: boolean) {
  const filter = { userId, ...(unreadOnly ? { readAt: { $exists: false } } : {}) };
  const [items, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(50),
    Notification.countDocuments({ userId, readAt: { $exists: false } }),
  ]);
  return { items: items.map(toNotificationDTO), unread };
}

export async function markRead(userId: Types.ObjectId, id: string) {
  const n = await Notification.findOneAndUpdate({ _id: id, userId }, { $set: { readAt: new Date() } }, { returnDocument: 'after' });
  if (!n) throw AppError.notFound('Notification');
  return n;
}

export async function markAllRead(userId: Types.ObjectId) {
  await Notification.updateMany({ userId, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
}
