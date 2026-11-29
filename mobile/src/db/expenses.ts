import type { SQLiteDatabase } from 'expo-sqlite';

export const DATABASE_NAME = 'expenses.db';

export type Expense = {
  id: number;
  amount_cents: number;
  category: string;
  note: string;
  date: string; // YYYY-MM-DD
  created_at: string;
};

export type ExpenseInput = {
  amount_cents: number;
  category: string;
  note: string;
  date: string;
};

export type CategoryTotal = { category: string; total_cents: number; count: number };

const SCHEMA_VERSION = 1;

/** Runs once when the database opens; applies migrations using PRAGMA user_version. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

  if (version === 0) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        category TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        date TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (date);
    `);
    version = 1;
  }

  await db.execAsync(`PRAGMA user_version = ${version}`);
}

export function listExpensesForMonth(db: SQLiteDatabase, monthKey: string) {
  return db.getAllAsync<Expense>(
    `SELECT * FROM expenses WHERE substr(date, 1, 7) = ? ORDER BY date DESC, id DESC`,
    monthKey,
  );
}

export function getExpense(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<Expense>('SELECT * FROM expenses WHERE id = ?', id);
}

export async function addExpense(db: SQLiteDatabase, e: ExpenseInput): Promise<number> {
  const res = await db.runAsync(
    'INSERT INTO expenses (amount_cents, category, note, date) VALUES (?, ?, ?, ?)',
    e.amount_cents,
    e.category,
    e.note,
    e.date,
  );
  return res.lastInsertRowId;
}

export async function updateExpense(db: SQLiteDatabase, id: number, e: ExpenseInput) {
  await db.runAsync(
    'UPDATE expenses SET amount_cents = ?, category = ?, note = ?, date = ? WHERE id = ?',
    e.amount_cents,
    e.category,
    e.note,
    e.date,
    id,
  );
}

export async function deleteExpense(db: SQLiteDatabase, id: number) {
  await db.runAsync('DELETE FROM expenses WHERE id = ?', id);
}

export function totalsByCategory(db: SQLiteDatabase, monthKey: string) {
  return db.getAllAsync<CategoryTotal>(
    `SELECT category, SUM(amount_cents) AS total_cents, COUNT(*) AS count
     FROM expenses WHERE substr(date, 1, 7) = ?
     GROUP BY category ORDER BY total_cents DESC`,
    monthKey,
  );
}
