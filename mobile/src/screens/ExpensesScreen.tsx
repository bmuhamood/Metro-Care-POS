import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Picker } from '../ui';
import { formatCurrency, formatDate } from '../lib/format';

const CATEGORIES = ['Rent', 'Utilities', 'Transport', 'Supplies', 'Salaries', 'Marketing', 'Maintenance', 'Other'];

export default function ExpensesScreen() {
  const { data, addExpense, deleteExpense, myBranch, catchErr, toast } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState('Other');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const list = data.expenses.filter((e) => e.branchId === myBranch?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const total = list.reduce((a, e) => a + e.amount, 0);

  const submit = async () => {
    const amt = Number(amount);
    if (!amt) { toast('Enter an amount'); return; }
    setBusy(true);
    try {
      await addExpense(cat, desc, amt);
      setDesc(''); setAmount(''); setOpen(false);
    } catch (e) {
      catchErr(e, 'Could not save expense');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Text style={{ color: colors.sub }}>Total expenses ({myBranch?.name || '—'})</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.danger }}>{formatCurrency(total, s)}</Text>
      </Card>
      <SectionTitle title={`Records (${list.length})`} action={
        <Button label="Add" variant="outline" icon="add" onPress={() => setOpen(true)} />
      } />
      {list.length === 0 ? <Empty text="No expenses yet" icon="wallet-outline" /> : null}
      {list.map((e) => (
        <Card key={e.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{e.category}{e.description ? ` — ${e.description}` : ''}</Text>
              <Text style={{ color: colors.sub, fontSize: 12 }}>{formatDate(e.date)}</Text>
            </View>
            <Text style={{ fontWeight: '800', color: colors.danger }}>{formatCurrency(e.amount, s)}</Text>
            <Pressable onPress={() => deleteExpense(e.id)} hitSlop={10} style={{ marginLeft: 10 }}>
              <Ionicons name="trash-outline" size={18} color={colors.sub} />
            </Pressable>
          </Row>
        </Card>
      ))}

      <Sheet visible={open} title="Record expense" onClose={() => setOpen(false)}>
        <Picker label="Category" value={cat} options={CATEGORIES.map((c) => ({ label: c, value: c }))} onChange={setCat} />
        <Input label="Description" value={desc} onChangeText={setDesc} multiline />
        <Input label="Amount *" keyboardType="numeric" value={amount} onChangeText={setAmount} />
        <Button label="Save expense" onPress={submit} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}