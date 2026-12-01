import { categoryCreateSchema, categoryUpdateSchema, type CategoryDTO } from '@expense-tracker/shared';
import type { Types } from 'mongoose';
import type { z } from 'zod';

import { AppError } from '../../lib/errors';
import { Transaction } from '../transactions/model';
import { Budget } from '../budgets/model';
import { Category, type CategoryDoc } from './model';

export function toCategoryDTO(c: CategoryDoc): CategoryDTO {
  return {
    id: String(c._id),
    slug: c.slug,
    name: c.name,
    kind: c.kind as CategoryDTO['kind'],
    icon: c.icon ?? 'Tag',
    color: c.color ?? '#737373',
    keywords: c.keywords,
    isDefault: !!c.isDefault,
  };
}

export const listCategories = (userId: Types.ObjectId) =>
  Category.find({ userId, archived: false }).sort({ kind: 1, isDefault: -1, name: 1 });

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'category';
}

export async function createCategory(userId: Types.ObjectId, input: z.infer<typeof categoryCreateSchema>) {
  const base = slugify(input.name);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const clash = await Category.findOne({ userId, kind: input.kind, slug });
    if (clash) {
      if (!clash.archived && attempt === 0 && clash.name.toLowerCase() === input.name.toLowerCase()) {
        throw AppError.conflict('You already have a category with this name');
      }
      continue;
    }
    return Category.create({ ...input, userId, slug, isDefault: false });
  }
  throw AppError.conflict('Could not create a unique category name');
}

export async function updateCategory(userId: Types.ObjectId, id: string, input: z.infer<typeof categoryUpdateSchema>) {
  const c = await Category.findOneAndUpdate({ _id: id, userId, archived: false }, { $set: input }, { returnDocument: 'after', runValidators: true });
  if (!c) throw AppError.notFound('Category');
  return c;
}

/** Categories in use are archived (history stays intact); unused ones are removed. */
export async function deleteCategory(userId: Types.ObjectId, id: string) {
  const c = await Category.findOne({ _id: id, userId, archived: false });
  if (!c) throw AppError.notFound('Category');
  if (c.slug.startsWith('other-')) throw AppError.badRequest('The fallback "Other" categories cannot be deleted');
  const [txCount, budgetCount] = await Promise.all([
    Transaction.countDocuments({ userId, categoryId: c._id }),
    Budget.countDocuments({ userId, categoryId: c._id }),
  ]);
  if (txCount + budgetCount > 0) {
    await Budget.deleteMany({ userId, categoryId: c._id });
    c.archived = true;
    await c.save();
  } else {
    await c.deleteOne();
  }
}

/** Resolves a category id for this user and kind (used when creating transactions). */
export async function requireCategory(userId: Types.ObjectId, id: string, kind?: string) {
  const c = await Category.findOne({ _id: id, userId });
  if (!c) throw AppError.validation([{ location: 'body', path: 'categoryId', message: 'Unknown category' }]);
  if (kind && c.kind !== kind) {
    throw AppError.validation([{ location: 'body', path: 'categoryId', message: `Category is not an ${kind} category` }]);
  }
  return c;
}
