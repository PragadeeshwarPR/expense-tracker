import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { MonthSwitcher } from '../../components/MonthSwitcher';
import { type CategoryTotal, totalsByCategory } from '../../db/expenses';
import { getCategory } from '../../lib/categories';
import { formatCents, toMonthKey } from '../../lib/format';
import { useTheme } from '../../lib/theme';

export default function SummaryScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));
  const [totals, setTotals] = useState<CategoryTotal[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      totalsByCategory(db, month).then((rows) => active && setTotals(rows));
      return () => {
        active = false;
      };
    }, [db, month]),
  );

  const grandTotal = totals.reduce((s, r) => s + r.total_cents, 0);

  return (
    <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={{ paddingBottom: 32 }}>
      <MonthSwitcher month={month} onChange={setMonth} />
      <View style={[styles.card, { backgroundColor: t.card }]}>
        <Text style={[styles.label, { color: t.muted }]}>Total</Text>
        <Text style={[styles.total, { color: t.text }]}>{formatCents(grandTotal)}</Text>

        {totals.length === 0 ? (
          <Text style={{ color: t.muted, marginTop: 16 }}>Nothing spent this month yet.</Text>
        ) : (
          totals.map((r) => {
            const c = getCategory(r.category);
            const pct = grandTotal ? r.total_cents / grandTotal : 0;
            return (
              <View key={r.category} style={styles.item}>
                <View style={styles.itemHeader}>
                  <Text style={[styles.itemLabel, { color: t.text }]}>
                    {c.emoji} {c.label}
                    <Text style={{ color: t.muted, fontWeight: '400' }}>
                      {'  '}
                      {r.count} {r.count === 1 ? 'item' : 'items'}
                    </Text>
                  </Text>
                  <Text style={[styles.itemValue, { color: t.text }]}>
                    {formatCents(r.total_cents)} · {Math.round(pct * 100)}%
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: t.border }]}>
                  <View style={[styles.bar, { width: `${pct * 100}%`, backgroundColor: c.color }]} />
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, borderRadius: 16, padding: 20 },
  label: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  total: { fontSize: 34, fontWeight: '700', marginTop: 4, marginBottom: 8 },
  item: { marginTop: 16 },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  itemLabel: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  itemValue: { fontSize: 15, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
});
