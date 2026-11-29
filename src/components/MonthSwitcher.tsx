import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatMonth, shiftMonth, toMonthKey } from '../lib/format';
import { useTheme } from '../lib/theme';

type Props = { month: string; onChange: (month: string) => void };

export function MonthSwitcher({ month, onChange }: Props) {
  const t = useTheme();
  const isCurrent = month === toMonthKey(new Date());

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityLabel="Previous month"
        hitSlop={12}
        onPress={() => onChange(shiftMonth(month, -1))}
      >
        <Text style={[styles.arrow, { color: t.primary }]}>‹</Text>
      </Pressable>
      <Text style={[styles.label, { color: t.text }]}>{formatMonth(month)}</Text>
      <Pressable
        accessibilityLabel="Next month"
        hitSlop={12}
        disabled={isCurrent}
        onPress={() => onChange(shiftMonth(month, 1))}
      >
        <Text style={[styles.arrow, { color: isCurrent ? t.border : t.primary }]}>›</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  arrow: { fontSize: 32, fontWeight: '300', paddingHorizontal: 8 },
  label: { fontSize: 17, fontWeight: '600' },
});
