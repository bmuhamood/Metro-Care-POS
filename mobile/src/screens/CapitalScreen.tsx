import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Divider, PageHeader, SearchBar, FilterChips, Picker } from '../ui';
import { formatCurrency } from '../lib/format';

import { useT } from '../lib/i18n';
export default function CapitalScreen() {
  
  const t = useT();const { data, addCapital, myBranch, catchErr, toast, user } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'with_capital' | 'none'>('all');
  const [selectedBranch, setSelectedBranch] = useState(myBranch?.id || data.branches[0]?.id || '');

  const branchId = user?.role === 'admin' ? selectedBranch : (myBranch?.id || '');
  const activeBranch = data.branches.find((b) => b.id === branchId);
  const cap = data.capitals.find((c) => c.branchId === branchId);
  const acc = data.accountBalances.find((b) => b.branchId === branchId);
  const stockValue = data.branchStocks
    .filter((bs) => bs.branchId === branchId)
    .reduce((a, bs) => {
      const p = data.products.find((x) => x.id === bs.productId);
      return a + (p ? bs.quantity * p.sellingPrice : 0);
    }, 0);
  const totalSales = data.sales.filter((x) => x.branchId === branchId && x.paymentMethod !== 'credit').reduce((a, x) => a + x.amountPaid, 0);
  const totalExpenses = data.expenses.filter((x) => x.branchId === branchId).reduce((a, x) => a + x.amount, 0);
  const openingBalance = acc?.openingBalance || 0;
  const currentBalance = openingBalance + totalSales - totalExpenses;

  const submit = async () => {
    const amt = Number(amount);
    if (!amt) { toast('Enter an amount'); return; }
    setBusy(true);
    try {
      await addCapital(amt);
      setAmount(''); setOpen(false);
    } catch (e) {
      catchErr(e, 'Could not add capital');
    } finally {
      setBusy(false);
    }
  };

  const show = !search.trim() || ['capital', 'branch', activeBranch?.name || ''].join(' ').toLowerCase().includes(search.toLowerCase());

  return (
    <Screen>
      <PageHeader title={t('capital')} subtitle="Capital injections and account balance" right={
        <Button label="Add capital" variant="outline" icon="add-circle-outline" onPress={() => setOpen(true)} />
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search capital or branch..." />
      <FilterChips items={[{ id: 'all' as const, label: t('all') }, { id: 'with_capital' as const, label: 'Has capital' }, { id: 'none' as const, label: 'No capital' }]} value={filter} onChange={setFilter} />
      {user?.role === 'admin' ? (
        <Picker label="Branch" value={selectedBranch} options={data.branches.filter((b) => b.isActive).map((b) => ({ label: b.name, value: b.id }))} onChange={setSelectedBranch} />
      ) : null}
      {(show && (filter === 'all' || (filter === 'with_capital') === !!cap)) ? (
      <>
      <Card>
        <Text style={{ color: colors.sub }}>Total capital ({myBranch?.name || '—'})</Text>
        <Text style={{ fontSize: 24, fontWeight: '800', color: colors.primary }}>{formatCurrency(cap?.totalCapital || 0, s)}</Text>
      </Card>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ color: colors.sub }}>Initial capital</Text>
          <Text style={{ fontWeight: '700', color: colors.text }}>{formatCurrency(cap?.initialCapital || 0, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ color: colors.sub }}>Additional capital</Text>
          <Text style={{ fontWeight: '700', color: colors.text }}>{formatCurrency(cap?.additionalCapital || 0, s)}</Text>
        </Row>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ color: colors.sub }}>Stock value (at selling price)</Text>
          <Text style={{ fontWeight: '700', color: colors.text }}>{formatCurrency(stockValue, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ color: colors.sub }}>Opening balance</Text>
          <Text style={{ fontWeight: '700', color: colors.text }}>{formatCurrency(openingBalance, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ color: colors.sub }}>Sales (paid)</Text>
          <Text style={{ fontWeight: '700', color: colors.text }}>{formatCurrency(totalSales, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ color: colors.sub }}>Expenses</Text>
          <Text style={{ fontWeight: '700', color: colors.text }}>{formatCurrency(totalExpenses, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
          <Text style={{ fontWeight: '800', color: colors.text }}>Account balance</Text>
          <Text style={{ fontWeight: '800', color: currentBalance >= 0 ? colors.primary : colors.danger }}>{formatCurrency(currentBalance, s)}</Text>
        </Row>
      </Card>
      <SectionTitle title="Capital injections" />
      {!cap ? <Empty text="No capital recorded yet" icon="trending-up-outline" /> : null}
      </>
      ) : <Empty text="No capital matches your search or filter" icon="trending-up-outline" />}

      <Sheet visible={open} title="Add capital" onClose={() => setOpen(false)}>
        <Text style={{ color: colors.sub, marginBottom: 10 }}>Record additional capital injected into this branch.</Text>
        <Input label="Amount *" keyboardType="numeric" value={amount} onChangeText={setAmount} />
        <Button label="Add capital" onPress={submit} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}