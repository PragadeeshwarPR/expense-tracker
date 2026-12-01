import { type categoryCreateSchema, type categoryUpdateSchema, type CategoryDTO } from '@expense-tracker/shared';
import type { z } from 'zod';

import { db, type Db } from '../../lib/db';
import { AppError } from '../../lib/errors';

export type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  kind: CategoryDTO['kind'];
  icon: string;
  color: string;
  keywords: string[];
  is_default: boolean;
  archived: boolean;
};

export function toCategoryDTO(c: CategoryRow): CategoryDTO {
  return { id: c.id, slug: c.slug, name: c.name, kind: c.kind, icon: c.icon, color: c.color, keywords: c.keywords, isDefault: c.is_default };
}

export const listCategories = (userId: string, d: Db = db) =>
  d.query<CategoryRow>('select * from categories where user_id = $1 and not archived order by kind, is_default desc, name', [userId]);

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'category';
}

export async function createCategory(userId: string, input: z.infer<typeof categoryCreateSchema>): Promise<CategoryRow> {
  const base = slugify(input.name);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const clash = await db.one<CategoryRow>('select * from categories where user_id = $1 and kind = $2 and slug = $3', [userId, input.kind, slug]);
    if (clash) {
      if (!clash.archived && attempt === 0 && clash.name.toLowerCase() === input.name.toLowerCase()) {
        throw AppError.conflict('You already have a category with this name');
      }
      continue;
    }
    try {
      const row = await db.one<CategoryRow>(
        `insert into categories (user_id, slug, name, kind, icon, color, keywords, is_default)
         values ($1, $2, $3, $4, $5, $6, $7, false) returning *`,
        [userId, slug, input.name, input.kind, input.icon, input.color, input.keywords],
      );
      return row!;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') continue; // lost a race for this slug; try the next
      throw err;
    }
  }
  throw AppError.conflict('Could not create a unique category name');
}

export async function updateCategory(userId: string, id: string, input: z.infer<typeof categoryUpdateSchema>): Promise<CategoryRow> {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [col, v] of [['name', input.name], ['icon', input.icon], ['color', input.color], ['keywords', input.keywords]] as const) {
    if (v !== undefined) {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    }
  }
  params.push(id, userId);
  const row = await db.one<CategoryRow>(`update categories set ${sets.join(', ')} where id = $${params.length - 1} and user_id = $${params.length} and not archived returning *`, params);
  if (!row) throw AppError.notFound('Category');
  return row;
}

/** Categories in use are archived (history stays intact); unused ones are removed. */
export async function deleteCategory(userId: string, id: string): Promise<void> {
  const c = await db.one<CategoryRow>('select * from categories where id = $1 and user_id = $2 and not archived', [id, userId]);
  if (!c) throw AppError.notFound('Category');
  if (c.slug.startsWith('other-')) throw AppError.badRequest('The fallback "Other" categories cannot be deleted');
  const used = await db.one<{ n: number }>(
    `select (select count(*) from transactions where user_id = $1 and category_id = $2)
          + (select count(*) from import_rows where user_id = $1 and category_id = $2) as n`,
    [userId, id],
  );
  if ((used?.n ?? 0) > 0) {
    await db.query('delete from budgets where user_id = $1 and category_id = $2', [userId, id]);
    await db.query('update categories set archived = true where id = $1 and user_id = $2', [id, userId]);
  } else {
    await db.query('delete from categories where id = $1 and user_id = $2', [id, userId]); // budgets cascade
  }
}

/** Resolves a category for this user (and kind) — used when creating or editing transactions. */
export async function requireCategory(userId: string, id: string, kind?: string, d: Db = db): Promise<CategoryRow> {
  const c = await d.one<CategoryRow>('select * from categories where id = $1 and user_id = $2', [id, userId]);
  if (!c) throw AppError.validation([{ location: 'body', path: 'categoryId', message: 'Unknown category' }]);
  if (kind && c.kind !== kind) {
    throw AppError.validation([{ location: 'body', path: 'categoryId', message: `Category is not an ${kind} category` }]);
  }
  return c;
}
