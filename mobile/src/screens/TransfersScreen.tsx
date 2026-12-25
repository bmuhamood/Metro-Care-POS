import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Badge, Empty, Picker, Divider, SearchBar, FilterChips, PageHeader } from '../ui';
import { formatDateTime } from '../lib/format';

type Filter = 'all' | 'incoming' | 'outgoing' | 'pending' | 'completed';

import { useT } from '../lib/i18n';
export default function TransfersScreen() {
  
  const t = useT();const { data, createTransfer, completeTransfer, myBranch, getBranch, getProduct, catchErr, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [toBranch, setToBranch] = useState('');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<{ productId: string; quantity: number }[]>([]);
  const [completing, setCompleting] = useState<{ id: string } | null>(null);
  const [received, setReceived] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const inbound = useMemo(() => data.stockTransfers.filter((t) => t.toBranchId === myBranch?.id && t.status === 'pending')
    .filter((t) => !search.trim() || `${getBranch(t.fromBranchId)?.name || ''} ${t.items.map((i) => getProduct(i.productId)?.name || '').join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [data.stockTransfers, myBranch?.id, search, getBranch, getProduct]);

  const outbound = useMemo(() => data.stockTransfers.filter((t) => t.fromBranchId === myBranch?.id)
    .filter((t) => {
      const q = search.trim().toLowerCase();
      const mq = !q || `${getBranch(t.toBranchId)?.name || ''} ${t.status} ${t.items.map((i) => getProduct(i.productId)?.name || '').join(' ')}`.toLowerCase().includes(q);
      const mf = filter === 'all' || filter === 'incoming' || filter === 'outgoing' ||
        (filter === 'pending' ? t.status === 'pending' : t.status !== 'pending');
      return mq && mf;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [data.stockTransfers, myBranch?.id, search, filter, getBranch, getProduct]);

  const branchOptions = data.branches.filter((b) => b.isActive && b.id !== myBranch?.id).map((b) => ({ label: b.name, value: b.id }));
  const productOptions = data.products.filter((p) => p.isActive).map((p) => ({ label: p.name, value: p.id }));

  const addLine = () => {
    addProduct(productId, Number(qty) || 1);
  };

  const addProduct = (pid: string, quantity: number) => {
    if (!pid) return;
    setLines((prev) => {
      const ex = prev.find((l) => l.productId === pid);
      if (ex) return prev.map((l) => l.productId === pid ? { ...l, quantity: l.quantity + quantity } : l);
      return [...prev, { productId: pid, quantity }];
    });
    setProductId(''); setQty('');
  };

  const submit = async () => {
    if (!toBranch) { toast('Choose a destination branch'); return; }
    if (lines.length === 0) { toast('Pick at least one product'); return; }
    setBusy(true);
    try {
      await createTransfer(toBranch, lines, notes);
      setLines([]); setNotes(''); setToBranch(''); setOpen(false);
    } catch (e) {
      catchErr(e, 'Transfer failed');
    } finally {
      setBusy(false);
    }
  };

  const doComplete = async () => {
    if (!completing) return;
    const map: Record<string, number> = {};
    for (const it of data.stockTransfers.find((t) => t.id === completing.id)?.items || []) {
      map[it.productId] = Number(received[it.productId]) || it.quantity;
    }
    setBusy(true);
    try {
      await completeTransfer(completing.id, map);
      setCompleting(null); setReceived({});
    } catch (e) {
      catchErr(e, 'Completion failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title={t('transfers')} subtitle={myBranch?.name || 'Branch stock transfers'} right={
        <Button label="Transfer" variant="outline" icon="swap-horizontal" onPress={() => setOpen(true)} />
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search branch, product or status..." />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'incoming' as const, label: 'Incoming' },
        { id: 'outgoing' as const, label: 'Outgoing' }, { id: 'pending' as const, label: 'Pending' },
        { id: 'completed' as const, label: 'Completed' },
      ]} value={filter} onChange={setFilter} />

      {filter === 'all' || filter === 'incoming' ? (
        <>
          <SectionTitle title={`Incoming (${inbound.length})`} />
          {inbound.length === 0 ? null : inbound.map((t) => (
            <Card key={t.id} style={{ padding: 12 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '800', color: colors.text }}>From {getBranch(t.fromBranchId)?.name || '-'}</Text>
                <Badge label="Pending receive" color={colors.warning} />
              </Row>
              {t.items.map((it) => {
                const p = getProduct(it.productId);
                return <Text key={it.productId} style={{ color: colors.text, fontSize: 13, marginTop: 3 }}>• {p?.name || it.productId} × {it.quantity}</Text>;
              })}
              <Button label="Receive stock" onPress={() => setCompleting({ id: t.id })} icon="arrow-down-circle" />
            </Card>
          ))}
        </>
      ) : null}

      {filter === 'all' || filter === 'outgoing' || filter === 'pending' || filter === 'completed' ? (
        <>
          <Divider />
          <SectionTitle title="Outgoing" />
          {outbound.length === 0 ? <Empty text="No transfers match your search" icon="swap-horizontal" /> : null}
          {outbound.map((t) => (
            <Card key={t.id} style={{ padding: 12 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '800', color: colors.text }}>To {getBranch(t.toBranchId)?.name || '-'}</Text>
                <Badge label={t.status} color={t.status === 'pending' ? colors.warning : colors.primary} />
              </Row>
              <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>
                {t.items.reduce((a, i) => a + i.quantity, 0)} unit(s) · {formatDateTime(t.createdAt)}
              </Text>
            </Card>
          ))}
        </>
      ) : null}

      <Sheet visible={open} title="New transfer" onClose={() => setOpen(false)}>
        <Text style={{ color: colors.sub, marginBottom: 8 }}>From: {myBranch?.name || '-'}</Text>
        <Picker label="Destination branch" value={toBranch} options={[{ label: 'Select branch', value: '' }, ...branchOptions]} onChange={setToBranch} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 2 }}>
          <Text style={{ fontWeight: '700', color: colors.text }}>Items ({lines.length})</Text>
          <Text style={{ color: colors.sub, fontSize: 12 }}>Picking a product below adds it.</Text>
        </View>
        {lines.map((l, i) => {
          const p = getProduct(l.productId);
          return (
            <Row key={i} style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={{ flex: 1, color: colors.text }}>{p?.name || l.productId}</Text>
              <Text style={{ fontWeight: '700' }}>× {l.quantity}</Text>
              <Pressable onPress={() => setLines((prev) => prev.filter((x, j) => j !== i))} hitSlop={8} style={{ marginLeft: 12 }}>
                <Ionicons name="close-circle" size={18} color={colors.danger} />
              </Pressable>
            </Row>
          );
        })}
        <Picker label="Product" value={productId} options={[{ label: 'Select product', value: '' }, ...productOptions]} onChange={(v) => { if (v) { addProduct(v, Number(qty) || 1); } else { setProductId(''); } }} />
        <Row>
          <View style={{ flex: 1, marginRight: 8 }}><Input label="Quantity" keyboardType="numeric" value={qty} onChangeText={setQty} placeholder="1" /></View>
          <View style={{ flex: 1, justifyContent: 'flex-end' }}><Button label={t('add')} variant="subtle" onPress={addLine} disabled={!productId} /></View>
        </Row>
        <Input label="Notes" value={notes} onChangeText={setNotes} multiline />
        <Button label="Send transfer" onPress={submit} loading={busy} icon="paper-plane" />
      </Sheet>

      <Sheet visible={!!completing} title="Receive stock" onClose={() => { setCompleting(null); setReceived({}); }}>
        {completing ? (
          <>
            <Text style={{ color: colors.sub, marginBottom: 12 }}>Confirm quantities received.</Text>
            {data.stockTransfers.find((t) => t.id === completing.id)?.items.map((it) => {
              const p = getProduct(it.productId);
              return (
                <Input key={it.productId} label={p?.name || it.productId}
                  keyboardType="numeric" defaultValue={String(it.quantity)}
                  onChangeText={(t) => setReceived((prev) => ({ ...prev, [it.productId]: t }))} />
              );
            })}
            <Button label="Confirm received" onPress={doComplete} loading={busy} icon="checkmark-circle" />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
