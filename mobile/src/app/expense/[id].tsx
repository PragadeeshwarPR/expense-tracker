import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';

import { ExpenseForm } from '../../components/ExpenseForm';
import { type Expense, deleteExpense, getExpense, updateExpense } from '../../db/expenses';
import { useTheme } from '../../lib/theme';

export default function EditExpenseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const expenseId = Number(id);
  const db = useSQLiteContext();
  const t = useTheme();
  const [expense, setExpense] = useState<Expense | null | undefined>(undefined);

  useEffect(() => {
    getExpense(db, expenseId).then(setExpense);
  }, [db, expenseId]);

  if (expense === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: t.background }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (expense === null) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: t.background }}>
        <Text style={{ color: t.muted }}>This expense no longer exists.</Text>
      </View>
    );
  }

  return (
    <ExpenseForm
      initial={expense}
      submitLabel="Save changes"
      onSubmit={async (input) => {
        await updateExpense(db, expenseId, input);
        router.back();
      }}
      onDelete={() =>
        Alert.alert('Delete expense?', 'This cannot be undone.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              await deleteExpense(db, expenseId);
              router.back();
            },
          },
        ])
      }
    />
  );
}
