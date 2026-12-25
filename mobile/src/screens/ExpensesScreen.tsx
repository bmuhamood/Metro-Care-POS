import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Picker, SearchBar, FilterChips, PageHeader, ConfirmModal } from '../ui';
import { formatCurrency, formatDate } from '../lib/format';

const CATEGORIES = ['Rent', 'Utilities', 'Transport', 'Supplies', 'Salaries', 'Marketing', 'Maintenance', 'Other'];

import { useT } from '../lib/i18n';
export default function ExpensesScreen() {
  
  const t = useT();const { data, addExpense, deleteExpense, myBranch, catchErr, toast } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState('Other');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [delId, setDelId] = useState<string | null>(null);

  const all = data.expenses.filter((e) => e.branchId === myBranch?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const list = useMemo(() => all.filter((e) => {
    const q = search.trim().toLowerCase();
    const mq = !q || `${e.category} ${e.description} ${e.amount}`.toLowerCase().includes(q);
    const mf = filter === 'all' || e.category === filter;
    return mq && mf;
  }), [all.length, search, filter]);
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
      <PageHeader title={t('expenses')} subtitle={`Total shown: ${formatCurrency(total, s)}`} right={
        <Button label={t('add')} variant="outline" icon="add" onPress={() => setOpen(true)} />
      } />
      <Card>
        <Text style={{ color: colors.sub }}>Total expenses ({myBranch?.name || '-'})</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.danger }}>{formatCurrency(total, s)}</Text>
      </Card>
      <SearchBar value={search} onChange={setSearch} placeholder="Search category, description or amount..." />
      <FilterChips items={[{ id: 'all', label: t('all') }, ...CATEGORIES.map((c) => ({ id: c, label: c }))]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Records (${list.length})`} />
      {list.length === 0 ? <Empty text="No expenses match your search" icon="wallet-outline" /> : null}
      {list.map((e) => (
        <Card key={e.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{e.category}{e.description ? ` · ${e.description}` : ''}</Text>
              <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>{formatDate(e.date)}</Text>
            </View>
            <Text style={{ fontWeight: '800', color: colors.danger }}>{formatCurrency(e.amount, s)}</Text>
            <Pressable onPress={() => setDelId(e.id)} hitSlop={10} style={{ marginLeft: 10 }}>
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
      <ConfirmModal visible={!!delId} title="Delete expense?" message="This expense record will be removed."
        confirmLabel="Delete" onCancel={() => setDelId(null)}
        onConfirm={async () => { if (delId) await deleteExpense(delId); setDelId(null); }} />
    </Screen>
  );
}
