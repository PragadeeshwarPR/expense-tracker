export type CategoryId =
  | 'food'
  | 'transport'
  | 'shopping'
  | 'bills'
  | 'entertainment'
  | 'health'
  | 'other';

export type Category = {
  id: CategoryId;
  label: string;
  emoji: string;
  color: string;
};

export const CATEGORIES: Category[] = [
  { id: 'food', label: 'Food', emoji: '🍔', color: '#E8833A' },
  { id: 'transport', label: 'Transport', emoji: '🚌', color: '#3A7BE8' },
  { id: 'shopping', label: 'Shopping', emoji: '🛍️', color: '#B84AD9' },
  { id: 'bills', label: 'Bills', emoji: '🧾', color: '#D94A4A' },
  { id: 'entertainment', label: 'Fun', emoji: '🎬', color: '#2FAF7A' },
  { id: 'health', label: 'Health', emoji: '💊', color: '#E0B02F' },
  { id: 'other', label: 'Other', emoji: '📦', color: '#7A8594' },
];

export function getCategory(id: string): Category {
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}
