import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Badge } from '../ui';
import { formatCurrency, formatDate } from '../lib/format';

export default function CreditsScreen() {
  const { data, payCredit, myBranch, getCustomer, catchErr, toast } = useApp();
  const s = data.settings;
  const [paying, setPaying] = useState<{ id: string; amount: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const CREDIT_OPEN = ['pending', 'partial', 'outstanding'];
  const list = data.creditSales
    .filter((c) => c.branchId === myBranch?.id)
    .filter((c) => CREDIT_OPEN.includes(c.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
      <Card>
        <Text style={{ color: colors.sub }}>Outstanding credit ({myBranch?.name || '—'})</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.danger }}>{formatCurrency(totalOut, s)}</Text>
      </Card>
      <SectionTitle title={`Open credits (${list.length})`} />
      {list.length === 0 ? <Empty text="No outstanding credit" icon="checkmark-done" /> : null}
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
            <Text style={{ color: colors.sub, fontSize: 12, marginTop: 4 }}>Total {formatCurrency(c.totalAmount, s)} · Paid {formatCurrency(c.amountPaid, s)}</Text>
            <Button label="Record payment" variant="outline" icon="cash-outline" onPress={() => setPaying({ id: c.id, amount: '' })} />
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