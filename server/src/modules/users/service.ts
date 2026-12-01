import { DEFAULT_CATEGORIES, type UserDTO } from '@expense-tracker/shared';

import type { VerifiedToken } from '../../lib/auth/tokenVerifier';
import { db, withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';

export type ProfileRow = {
  id: string;
  email: string;
  display_name: string;
  photo_url: string | null;
  theme: UserDTO['preferences']['theme'];
  currency: UserDTO['preferences']['currency'];
  notify_budget_alerts: boolean;
  notify_goal_milestones: boolean;
  notify_import_complete: boolean;
  notify_weekly_summary: boolean;
  categories_seeded: boolean;
  has_demo_data: boolean;
  created_at: Date;
};

/**
 * Called on every authenticated request: ensures a profile exists and default categories are seeded.
 * Both steps are idempotent, so concurrent first requests cannot create duplicates.
 */
export async function findOrCreateProfile(identity: VerifiedToken): Promise<ProfileRow> {
  const email = (identity.email ?? `${identity.uid}@unknown.invalid`).toLowerCase();
  let profile = await db.one<ProfileRow>(
    `insert into profiles (id, email, display_name, photo_url)
     values ($1, $2, $3, $4)
     on conflict (id) do update set id = excluded.id
     returning *`,
    [identity.uid, email.slice(0, 254), (identity.name ?? email.split('@')[0] ?? 'there').slice(0, 80), identity.picture?.slice(0, 2048) ?? null],
  );
  if (!profile) throw new AppError(500, 'INTERNAL', 'Could not load account');
  if (!profile.categories_seeded) {
    await seedCategories(profile.id);
    profile = (await db.one<ProfileRow>('select * from profiles where id = $1', [profile.id])) ?? profile;
  }
  return profile;
}

async function seedCategories(userId: string) {
  await withTx(async (tx) => {
    const cols = ['user_id', 'slug', 'name', 'kind', 'icon', 'color', 'keywords', 'is_default'];
    const params: unknown[] = [];
    const rows = DEFAULT_CATEGORIES.map((c, i) => {
      params.push(userId, c.slug, c.name, c.kind, c.icon, c.color, c.keywords, true);
      return `(${cols.map((_, j) => `$${i * cols.length + j + 1}`).join(',')})`;
    });
    await tx.query(`insert into categories (${cols.join(',')}) values ${rows.join(',')} on conflict (user_id, kind, slug) do nothing`, params);
    await tx.query('update profiles set categories_seeded = true where id = $1', [userId]);
  });
}

export function toUserDTO(p: ProfileRow): UserDTO {
  return {
    id: p.id,
    email: p.email,
    displayName: p.display_name,
    ...(p.photo_url ? { photoURL: p.photo_url } : {}),
    preferences: {
      theme: p.theme,
      currency: p.currency,
      notifications: {
        budgetAlerts: p.notify_budget_alerts,
        goalMilestones: p.notify_goal_milestones,
        importComplete: p.notify_import_complete,
        weeklySummary: p.notify_weekly_summary,
      },
    },
    hasDemoData: p.has_demo_data,
    createdAt: p.created_at.toISOString(),
  };
}

type ProfileUpdate = {
  displayName?: string | undefined;
  preferences?: { theme?: string | undefined; currency?: string | undefined; notifications?: Record<string, boolean | undefined> | undefined } | undefined;
};

const NOTIFICATION_COLUMNS: Record<string, string> = {
  budgetAlerts: 'notify_budget_alerts',
  goalMilestones: 'notify_goal_milestones',
  importComplete: 'notify_import_complete',
  weeklySummary: 'notify_weekly_summary',
};

export async function getProfile(userId: string): Promise<ProfileRow> {
  const p = await db.one<ProfileRow>('select * from profiles where id = $1', [userId]);
  if (!p) throw AppError.notFound('Account');
  return p;
}

export async function updateProfile(userId: string, input: ProfileUpdate): Promise<ProfileRow> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (input.displayName !== undefined) add('display_name', input.displayName);
  if (input.preferences?.theme) add('theme', input.preferences.theme);
  if (input.preferences?.currency) add('currency', input.preferences.currency);
  for (const [k, v] of Object.entries(input.preferences?.notifications ?? {})) {
    const col = NOTIFICATION_COLUMNS[k];
    if (col && v !== undefined) add(col, v);
  }
  if (sets.length === 0) return getProfile(userId);
  params.push(userId);
  const p = await db.one<ProfileRow>(`update profiles set ${sets.join(', ')} where id = $${params.length} returning *`, params);
  if (!p) throw AppError.notFound('Account');
  return p;
}

/** Permanently removes the profile; every table cascades from it, so all of the user's data goes with it. */
export async function deleteAccountData(userId: string): Promise<void> {
  await db.query('delete from profiles where id = $1', [userId]);
}
