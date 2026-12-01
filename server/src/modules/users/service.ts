import { DEFAULT_CATEGORIES, type UserDTO } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import type { VerifiedToken } from '../../lib/auth/tokenVerifier';
import { AppError } from '../../lib/errors';
import { AIConversation } from '../assistant/model';
import { Budget } from '../budgets/model';
import { Category } from '../categories/model';
import { Goal } from '../goals/model';
import { Import, ImportRow } from '../imports/model';
import { Notification } from '../notifications/model';
import { Transaction } from '../transactions/model';
import { User, type UserDoc } from './model';

export async function findOrCreateUser(identity: VerifiedToken): Promise<UserDoc> {
  // Atomic upsert: concurrent first requests can't create two users (unique firebaseUid).
  const user = await User.findOneAndUpdate(
    { firebaseUid: identity.uid },
    {
      $setOnInsert: {
        firebaseUid: identity.uid,
        email: identity.email ?? `${identity.uid}@unknown.invalid`,
        displayName: identity.name ?? identity.email?.split('@')[0] ?? 'there',
        ...(identity.picture ? { photoURL: identity.picture } : {}),
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  if (!user) throw new AppError(500, 'INTERNAL', 'Could not load account');
  if (!user.categoriesSeeded) await seedCategories(user._id).then(() => User.updateOne({ _id: user._id }, { categoriesSeeded: true }));
  return user;
}

async function seedCategories(userId: Types.ObjectId) {
  try {
    await Category.insertMany(
      DEFAULT_CATEGORIES.map((c) => ({ ...c, userId, isDefault: true })),
      { ordered: false },
    );
  } catch (err) {
    // A concurrent request may have seeded already: duplicate-key errors are expected and harmless.
    const dupOnly = (err as { writeErrors?: { code?: number }[] }).writeErrors?.every((e) => e.code === 11000);
    if (!dupOnly && (err as { code?: number }).code !== 11000) throw err;
  }
}

export function toUserDTO(u: UserDoc): UserDTO {
  const p = u.preferences!;
  return {
    id: String(u._id),
    email: u.email,
    displayName: u.displayName ?? '',
    ...(u.photoURL ? { photoURL: u.photoURL } : {}),
    preferences: {
      theme: p.theme as UserDTO['preferences']['theme'],
      currency: p.currency as UserDTO['preferences']['currency'],
      notifications: {
        budgetAlerts: !!p.notifications?.budgetAlerts,
        goalMilestones: !!p.notifications?.goalMilestones,
        importComplete: !!p.notifications?.importComplete,
        weeklySummary: !!p.notifications?.weeklySummary,
      },
    },
    hasDemoData: !!u.hasDemoData,
    createdAt: u.createdAt.toISOString(),
  };
}

type ProfileUpdate = {
  displayName?: string | undefined;
  preferences?: { theme?: string | undefined; currency?: string | undefined; notifications?: Record<string, boolean | undefined> | undefined } | undefined;
};

export async function updateProfile(userId: Types.ObjectId, input: ProfileUpdate): Promise<UserDoc> {
  const $set: Record<string, unknown> = {};
  if (input.displayName !== undefined) $set.displayName = input.displayName;
  if (input.preferences?.theme) $set['preferences.theme'] = input.preferences.theme;
  if (input.preferences?.currency) $set['preferences.currency'] = input.preferences.currency;
  for (const [k, v] of Object.entries(input.preferences?.notifications ?? {})) {
    if (v !== undefined) $set[`preferences.notifications.${k}`] = v;
  }
  const user = await User.findOneAndUpdate({ _id: userId }, { $set }, { returnDocument: 'after', runValidators: true });
  if (!user) throw AppError.notFound('Account');
  return user;
}

/** Permanently removes the user and everything they own. */
export async function deleteAccountData(userId: Types.ObjectId): Promise<void> {
  await Promise.all([
    Transaction.deleteMany({ userId }),
    Budget.deleteMany({ userId }),
    Goal.deleteMany({ userId }),
    Notification.deleteMany({ userId }),
    AIConversation.deleteMany({ userId }),
    ImportRow.deleteMany({ userId }),
    Import.deleteMany({ userId }),
    Category.deleteMany({ userId }),
  ]);
  await User.deleteOne({ _id: userId });
}
