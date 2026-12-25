import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Badge, PageHeader, SearchBar, FilterChips } from '../ui';
import { formatCurrency, formatDate } from '../lib/format';

const CREDIT_OPEN = ['pending', 'partial', 'outstanding'];
type Filter = 'open' | 'all' | 'pending' | 'partial' | 'overdue';

import { useT } from '../lib/i18n';
export default function CreditsScreen() {
  
  const t = useT();const { data, payCredit, myBranch, getCustomer, catchErr, toast } = useApp();
  const s = data.settings;
  const [paying, setPaying] = useState<{ id: string; amount: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('open');

  const list = useMemo(() => data.creditSales
    .filter((c) => c.branchId === myBranch?.id)
    .filter((c) => {
      const cust = getCustomer(c.customerId);
      const q = search.trim().toLowerCase();
      const mq = !q || [cust?.name, cust?.phone, c.status].some((v) => String(v || '').toLowerCase().includes(q));
      const mf =
        filter === 'open' ? CREDIT_OPEN.includes(c.status) :
        filter === 'all' ? true :
        filter === 'overdue' ? !!c.dueDate && new Date(c.dueDate).getTime() < Date.now() && c.balance > 0 :
        c.status === filter;
      return mq && mf;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [data.creditSales, myBranch?.id, search, filter, getCustomer]);
  const totalOut = list.reduce((a, c) => a + c.balance, 0);

  const submit = async () => {
    if (!paying) return;
    const amt = Number(paying.amount);
    if (!amt) { toast('Enter an amount'); return; }
    setBusy(true);
    try {
      await payCredit(paying.id, amt);
      setPaying(null);
    } catch (e) {
      catchErr(e, 'Payment failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title="Credit Sales" subtitle={`Outstanding: ${formatCurrency(totalOut, s)}`} />
      <Card>
        <Text style={{ color: colors.sub }}>Balance due ({myBranch?.name || '-'})</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.danger }}>{formatCurrency(totalOut, s)}</Text>
      </Card>
      <SearchBar value={search} onChange={setSearch} placeholder="Search customer or status..." />
      <FilterChips items={[
        { id: 'open' as const, label: 'Open' }, { id: 'all' as const, label: t('all') },
        { id: 'pending' as const, label: 'Pending' }, { id: 'partial' as const, label: 'Partial' },
        { id: 'overdue' as const, label: 'Overdue' },
      ]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Credits (${list.length})`} />
      {list.length === 0 ? <Empty text="No credit records match your search" icon="checkmark-done" /> : null}
      {list.map((c) => {
        const cust = getCustomer(c.customerId);
        return (
          <Card key={c.id} style={{ padding: 12 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{cust?.name || 'Walk-in customer'}</Text>
                <Text style={{ color: colors.sub, fontSize: 12 }}>{formatDate(c.createdAt)} · balance due</Text>
              </View>
              <Badge label={formatCurrency(c.balance, s)} color={colors.danger} />
            </Row>
            <Text style={{ color: colors.sub, fontSize: 12, marginTop: 4 }}>
              Total {formatCurrency(c.totalAmount, s)} · Paid {formatCurrency(c.amountPaid, s)}
            </Text>
            {c.balance > 0 ? <Button label="Record payment" variant="outline" icon="cash-outline" onPress={() => setPaying({ id: c.id, amount: '' })} /> : null}
          </Card>
        );
      })}

      <Sheet visible={!!paying} title="Record credit payment" onClose={() => setPaying(null)}>
        {paying ? (
          <>
            <Text style={{ color: colors.sub, marginBottom: 10 }}>
              Amount still owed: {formatCurrency(data.creditSales.find((x) => x.id === paying.id)?.balance || 0, s)}
            </Text>
            <Input label="Amount received" keyboardType="numeric" value={paying.amount} onChangeText={(t) => setPaying({ ...paying, amount: t })} />
            <Button label="Save payment" onPress={submit} loading={busy} icon="checkmark" />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
