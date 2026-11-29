import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { ExpenseForm } from '../../components/ExpenseForm';
import { addExpense } from '../../db/expenses';

export default function NewExpenseScreen() {
  const db = useSQLiteContext();
  return (
    <ExpenseForm
      submitLabel="Save"
      onSubmit={async (input) => {
        await addExpense(db, input);
        router.back();
      }}
    />
  );
}
