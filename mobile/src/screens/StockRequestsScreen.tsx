import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Badge, Empty, Picker, Divider } from '../ui';
import { formatCurrency, formatDateTime } from '../lib/format';

export default function StockRequestsScreen() {
  const { data, addStockRequest, catchErr, toast, myBranch } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<{ productId: string; quantity: number }[]>([]);
  const [busy, setBusy] = useState(false);

  const mine = data.stockRequests
    .filter((r) => r.branchId === myBranch?.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const options = data.products.filter((p) => p.isActive).map((p) => ({ label: p.name, value: p.id }));

  const addLine = () => {
    if (!productId) return;
    setLines((prev) => [...prev, { productId, quantity: Number(qty) || 1 }]);
    setProductId(''); setQty('');
  };

  const submit = async () => {
    if (lines.length === 0) { toast('Add at least one line'); return; }
    setBusy(true);
    try {
      await addStockRequest(lines, notes);
      setLines([]); setNotes(''); setOpen(false);
    } catch (e) {
      catchErr(e, 'Could not submit request');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <SectionTitle title={`My requests (${mine.length})`} action={
        <Button label="New request" variant="outline" icon="add" onPress={() => setOpen(true)} />
      } />

      {mine.length === 0 ? <Empty text="No stock requests yet" icon="cart-outline" /> : null}
      {mine.map((r) => (
        <Card key={r.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.text }}>{r.requestNumber}</Text>
            <Badge label={r.status} color={r.status === 'pending' ? colors.warning : r.status === 'approved' ? colors.primary : colors.danger} />
          </Row>
          <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>
            {r.items.reduce((a, i) => a + i.requestedQuantity, 0)} unit(s) · {formatDateTime(r.createdAt)}
          </Text>
          {r.status === 'rejected' && r.rejectionReason ? (
            <Text style={{ color: colors.danger, marginTop: 6, fontSize: 13 }}>Reason: {r.rejectionReason}</Text>
          ) : null}
        </Card>
      ))}

      <Sheet visible={open} title="New stock request" onClose={() => setOpen(false)}>
        <Divider />
        <Text style={{ color: colors.sub, marginBottom: 8 }}>Add items your branch needs from the central stock.</Text>
        {lines.map((l, i) => {
          const p = data.products.find((x) => x.id === l.productId);
          return (
            <Row key={i} style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={{ flex: 1, color: colors.text }}>{p?.name || l.productId}</Text>
              <Text style={{ fontWeight: '700', color: colors.text }}>× {l.quantity}</Text>
              <Pressable onPress={() => setLines((prev) => prev.filter((x, j) => j !== i))} hitSlop={8} style={{ marginLeft: 12 }}>
                <Ionicons name="close-circle" size={18} color={colors.danger} />
              </Pressable>
            </Row>
          );
        })}
        <Picker label="Product" value={productId} options={[{ label: 'Select product…', value: '' }, ...options]} onChange={setProductId} />
        <Row>
          <View style={{ flex: 1, marginRight: 8 }}><Input label="Quantity" keyboardType="numeric" value={qty} onChangeText={setQty} /></View>
          <View style={{ flex: 1, justifyContent: 'flex-end' }}><Button label="Add line" variant="subtle" onPress={addLine} /></View>
        </Row>
        <Input label="Notes" value={notes} onChangeText={setNotes} multiline />
        <Button label="Submit request" onPress={submit} loading={busy} icon="paper-plane" />
      </Sheet>
    </Screen>
  );
}