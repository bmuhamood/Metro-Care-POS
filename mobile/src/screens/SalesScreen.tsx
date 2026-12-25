import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Screen, Card, Row, Badge, Empty, SearchBar, FilterChips, PageHeader, Sheet, InfoBanner, Button, Input, Picker, Divider } from '../ui';
import { formatCurrency, isToday } from '../lib/format';
import { Sale } from '../lib/api';
import { useT } from '../lib/i18n';

type Filter = 'all' | 'today' | 'week' | 'credit' | 'cash' | 'returned';

export default function SalesScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, getBranch, getProduct, returnSale, catchErr, toast, user } = useApp();
  const t = useT();
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [branchId, setBranchId] = useState('all');
  const [returning, setReturning] = useState<Sale | null>(null);
  const [reason, setReason] = useState('');
  const [qtyByItem, setQtyByItem] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => data.sales
    .filter((sl) => {
      const q = search.trim().toLowerCase();
      const mq = !q || sl.invoiceNumber.toLowerCase().includes(q) ||
        (sl.customerId && data.customers.find((c) => c.id === sl.customerId)?.name.toLowerCase().includes(q)) ||
        sl.items.some((i) => getProduct(i.productId)?.name.toLowerCase().includes(q));
      const days = (Date.now() - new Date(sl.createdAt).getTime()) / 86400000;
      const mf =
        filter === 'all' ? true :
        filter === 'today' ? isToday(sl.createdAt) :
        filter === 'week' ? days <= 7 :
        filter === 'credit' ? sl.paymentMethod === 'credit' :
        filter === 'cash' ? sl.paymentMethod === 'cash' :
        sl.isReturned;
      const mb = branchId === 'all' || sl.branchId === branchId;
      return mq && mf && mb;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100), [data.sales, data.customers, search, filter, branchId, getProduct]);

  const openReturn = (sl: Sale) => { setReturning(sl); setReason(''); setQtyByItem({}); };
  const returnLines = returning ? returning.items.map((it: any) => ({
    item: it,
    product: getProduct(it.productId),
    left: Math.max(0, Number(it.quantity) - Number(it.returnedQty || 0)),
    unitRefund: it.quantity > 0 ? it.total / it.quantity : 0,
  })) : [];
  const refund = returnLines.reduce((a, l) => a + (Number(qtyByItem[l.item.id] || 0) > 0 ? Number(qtyByItem[l.item.id]) * l.unitRefund : 0), 0);

  const submitReturn = async () => {
    if (!returning) return;
    const items = returnLines.filter((l) => Number(qtyByItem[l.item.id] || 0) > 0)
      .map((l) => ({ saleItemId: l.item.id, qty: Number(qtyByItem[l.item.id]) }));
    if (items.length === 0) { toast('Choose at least one item to return.'); return; }
    if (!reason.trim()) { toast('Enter the reason for this return.'); return; }
    setBusy(true);
    try {
      await returnSale(returning.id, reason.trim(), items);
      setReturning(null);
      toast(`Return recorded. Refund ${formatCurrency(refund, s)}`, 'success');
    } catch (e) {
      catchErr(e, 'Could not process return');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title={t('sales')} subtitle={`${list.length} sales`} />
      <SearchBar value={search} onChange={setSearch} placeholder={t('search_here')} />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'today' as const, label: t('today') },
        { id: 'week' as const, label: t('week') }, { id: 'cash' as const, label: t('cash') },
        { id: 'credit' as const, label: t('credit') }, { id: 'returned' as const, label: 'Returned' },
      ]} value={filter} onChange={setFilter} />
      {user?.role === 'admin' && data.branches.length > 1 ? (
        <Picker label="Branch" value={branchId} options={[{ label: 'All branches', value: 'all' }, ...data.branches.map((b) => ({ label: b.name, value: b.id }))]} onChange={setBranchId} />
      ) : null}

      {list.length === 0 ? <Empty text=" {t('no_sales_found')}" icon="receipt-outline" /> : null}
      {list.map((sl) => (
        <Card key={sl.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.text, fontSize: 15 }}>{sl.invoiceNumber}</Text>
            <Row>
              {sl.isReturned ? <View style={{ marginRight: 6 }}><Badge label="Returned" color={colors.danger} soft /></View> : null}
              <Badge label={sl.paymentMethod.toUpperCase()} color={sl.paymentMethod === 'credit' ? colors.warning : colors.primary} soft />
            </Row>
          </Row>
          <Text style={{ color: colors.sub, fontSize: 12, marginTop: 3 }}>
            {getBranch(sl.branchId)?.name || '-'} · {new Date(sl.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
          </Text>
          <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <Text style={{ color: colors.sub, fontSize: 12 }}>{sl.items.reduce((a, i) => a + i.quantity, 0)} item(s)</Text>
            <Text style={{ fontWeight: '800', color: colors.primaryDark, fontSize: 16 }}>{formatCurrency(sl.totalAmount, s)}</Text>
          </Row>
          <Row style={{ marginTop: 8 }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Button label="Receipt" variant="outline" icon="receipt-outline" onPress={() => nav.navigate('Receipt', { id: sl.id })} />
            </View>
            {!sl.isReturned ? (
              <View style={{ flex: 1 }}>
                <Button label={t('back')} variant="subtle" icon="arrow-undo-outline" onPress={() => openReturn(sl)} />
              </View>
            ) : null}
          </Row>
        </Card>
      ))}

      <Sheet visible={!!returning} title={`Return items - ${returning?.invoiceNumber || ''}`} onClose={() => setReturning(null)}>
        <InfoBanner text="Select the items coming back and give a reason. Stock is restored and the refund is recorded automatically." />
        {returnLines.map((l) => (
          <Card key={l.item.id} style={{ padding: 10 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{l.product?.name || 'Unknown'}</Text>
              <Text style={{ color: colors.sub, fontSize: 12 }}>Max {l.left}</Text>
            </Row>
            {l.left > 0 ? (
              <Row style={{ marginTop: 6 }}>
                <Text style={{ color: colors.sub, fontSize: 12, marginRight: 8 }}>Return qty:</Text>
                <TextInput value={qtyByItem[l.item.id] || ''} placeholder="0" keyboardType="decimal-pad"
                  onChangeText={(t) => {
                    const v = Number(t);
                    if (t !== '' && (!Number.isFinite(v) || v < 0)) return;
                    setQtyByItem((q) => ({ ...q, [l.item.id]: v > l.left ? String(l.left) : t }));
                  }}
                  style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, color: colors.text, width: 90, fontWeight: '700' }} />
              </Row>
            ) : <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>Already returned</Text>}
          </Card>
        ))}
        <Input label="Reason *" value={reason} onChangeText={setReason} placeholder="Damaged, wrong item, customer changed mind..." />
        <Divider />
        <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <Text style={{ color: colors.sub }}>Estimated refund</Text>
          <Text style={{ fontWeight: '900', color: colors.primary }}>{formatCurrency(refund, s)}</Text>
        </Row>
        <Button label="Confirm return" variant="danger" icon="arrow-undo-outline" loading={busy} onPress={submitReturn} />
      </Sheet>
    </Screen>
  );
}
