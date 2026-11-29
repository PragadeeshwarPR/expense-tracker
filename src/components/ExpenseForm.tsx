import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { ExpenseInput } from '../db/expenses';
import { CATEGORIES } from '../lib/categories';
import { isValidISODate, parseAmountToCents, toISODate } from '../lib/format';
import { useTheme } from '../lib/theme';

type Props = {
  initial?: ExpenseInput;
  submitLabel: string;
  onSubmit: (input: ExpenseInput) => Promise<void>;
  onDelete?: () => void;
};

export function ExpenseForm({ initial, submitLabel, onSubmit, onDelete }: Props) {
  const t = useTheme();
  const [amount, setAmount] = useState(initial ? (initial.amount_cents / 100).toFixed(2) : '');
  const [category, setCategory] = useState(initial?.category ?? 'food');
  const [note, setNote] = useState(initial?.note ?? '');
  const [date, setDate] = useState(initial?.date ?? toISODate(new Date()));
  const [saving, setSaving] = useState(false);

  async function handleSubmit() {
    const cents = parseAmountToCents(amount);
    if (cents === null) {
      Alert.alert('Invalid amount', 'Enter a positive amount, e.g. 12.50');
      return;
    }
    if (!isValidISODate(date)) {
      Alert.alert('Invalid date', 'Use the format YYYY-MM-DD');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ amount_cents: cents, category, note: note.trim(), date });
    } finally {
      setSaving(false);
    }
  }

  const inputStyle = [styles.input, { backgroundColor: t.card, color: t.text, borderColor: t.border }];

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={[styles.label, { color: t.muted }]}>Amount</Text>
        <TextInput
          style={[inputStyle, styles.amount]}
          value={amount}
          onChangeText={setAmount}
          placeholder="0.00"
          placeholderTextColor={t.muted}
          keyboardType="decimal-pad"
          autoFocus={!initial}
        />

        <Text style={[styles.label, { color: t.muted }]}>Category</Text>
        <View style={styles.chips}>
          {CATEGORIES.map((c) => {
            const selected = c.id === category;
            return (
              <Pressable
                key={c.id}
                onPress={() => setCategory(c.id)}
                style={[
                  styles.chip,
                  { borderColor: selected ? c.color : t.border, backgroundColor: selected ? c.color + '22' : t.card },
                ]}
              >
                <Text style={{ color: t.text }}>
                  {c.emoji} {c.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, { color: t.muted }]}>Note</Text>
        <TextInput
          style={inputStyle}
          value={note}
          onChangeText={setNote}
          placeholder="What was it for?"
          placeholderTextColor={t.muted}
          maxLength={120}
        />

        <Text style={[styles.label, { color: t.muted }]}>Date</Text>
        <TextInput
          style={inputStyle}
          value={date}
          onChangeText={setDate}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={t.muted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="numbers-and-punctuation"
        />

        <Pressable
          onPress={handleSubmit}
          disabled={saving}
          style={[styles.button, { backgroundColor: t.primary, opacity: saving ? 0.6 : 1 }]}
        >
          <Text style={styles.buttonText}>{submitLabel}</Text>
        </Pressable>

        {onDelete && (
          <Pressable onPress={onDelete} style={styles.deleteButton}>
            <Text style={{ color: t.danger, fontWeight: '600', fontSize: 16 }}>Delete expense</Text>
          </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 8 },
  label: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', marginTop: 12 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  amount: { fontSize: 28, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 },
  button: { marginTop: 28, borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  deleteButton: { alignItems: 'center', paddingVertical: 16 },
});
