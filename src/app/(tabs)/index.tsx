import { Link, router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { MonthSwitcher } from '../../components/MonthSwitcher';
import { type Expense, listExpensesForMonth } from '../../db/expenses';
import { getCategory } from '../../lib/categories';
import { formatCents, formatDay, toMonthKey } from '../../lib/format';
import { useTheme } from '../../lib/theme';

export default function ExpensesScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));
  const [expenses, setExpenses] = useState<Expense[]>([]);

  // Reload whenever the screen regains focus (e.g. after adding/editing) or the month changes.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listExpensesForMonth(db, month).then((rows) => active && setExpenses(rows));
      return () => {
        active = false;
      };
    }, [db, month]),
  );

  const total = useMemo(() => expenses.reduce((sum, e) => sum + e.amount_cents, 0), [expenses]);

  const sections = useMemo(() => {
    const byDay = new Map<string, Expense[]>();
    for (const e of expenses) {
      const list = byDay.get(e.date) ?? [];
      list.push(e);
      byDay.set(e.date, list);
    }
    return [...byDay.entries()].map(([date, data]) => ({
      title: date,
      dayTotal: data.reduce((s, e) => s + e.amount_cents, 0),
      data,
    }));
  }, [expenses]);

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <MonthSwitcher month={month} onChange={setMonth} />
      <View style={[styles.totalCard, { backgroundColor: t.card }]}>
        <Text style={[styles.totalLabel, { color: t.muted }]}>Spent this month</Text>
        <Text style={[styles.totalValue, { color: t.text }]}>{formatCents(total)}</Text>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(e) => String(e.id)}
        contentContainerStyle={{ paddingBottom: 120 }}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: t.muted }]}>{formatDay(section.title)}</Text>
            <Text style={[styles.sectionTitle, { color: t.muted }]}>{formatCents(section.dayTotal)}</Text>
          </View>
        )}
        renderItem={({ item }) => {
          const c = getCategory(item.category);
          return (
            <Pressable
              onPress={() => router.push(`/expense/${item.id}`)}
              style={[styles.row, { backgroundColor: t.card, borderColor: t.border }]}
            >
              <View style={[styles.icon, { backgroundColor: c.color + '22' }]}>
                <Text style={{ fontSize: 18 }}>{c.emoji}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: t.text }]} numberOfLines={1}>
                  {item.note || c.label}
                </Text>
                {item.note ? <Text style={{ color: t.muted, fontSize: 13 }}>{c.label}</Text> : null}
              </View>
              <Text style={[styles.amount, { color: t.text }]}>{formatCents(item.amount_cents)}</Text>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: t.muted }]}>No expenses this month. Tap + to add one.</Text>
        }
      />

      <Link href="/expense/new" asChild>
        <Pressable accessibilityLabel="Add expense" style={[styles.fab, { backgroundColor: t.primary }]}>
          <Text style={styles.fabText}>+</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  totalCard: { marginHorizontal: 16, borderRadius: 16, padding: 20, marginBottom: 8 },
  totalLabel: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  totalValue: { fontSize: 34, fontWeight: '700', marginTop: 4 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 6,
  },
  sectionTitle: { fontSize: 13, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 6,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 16, fontWeight: '500' },
  amount: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  empty: { textAlign: 'center', marginTop: 48, fontSize: 15 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: { color: '#fff', fontSize: 32, lineHeight: 34, fontWeight: '400' },
});
