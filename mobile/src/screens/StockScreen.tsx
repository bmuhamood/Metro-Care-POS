import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Badge, Picker, Divider, SearchBar, FilterChips, PageHeader, Empty } from '../ui';
import { formatCurrency, formatDateTime } from '../lib/format';

type Filter = 'all' | 'in_stock' | 'low' | 'out';

import { useT } from '../lib/i18n';
export default function StockScreen() {
  
  const t = useT();const { data, getStock, getProduct, adjustStock, catchErr, myBranch } = useApp();
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [movSearch, setMovSearch] = useState('');
  const [adjust, setAdjust] = useState<{ productId: string; type: 'in' | 'out'; delta: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => data.products
    .filter((p) => p.isActive &&
      (!search.trim() || `${p.name} ${p.sku} ${p.barcode}`.toLowerCase().includes(search.trim().toLowerCase())))
    .map((p) => ({ p, qty: getStock(p.id) }))
    .filter(({ p, qty }) =>
      filter === 'all' ? true :
      filter === 'in_stock' ? qty > p.minimumStock :
      filter === 'low' ? qty > 0 && qty <= p.minimumStock : qty <= 0)
    .sort((a, b) => a.p.name.localeCompare(b.p.name)), [data.products, search, filter, getStock]);

  const movements = useMemo(() => data.stockMovements
    .filter((m) => m.branchId === myBranch?.id)
    .filter((m) => !movSearch.trim() || `${getProduct(m.productId)?.name || ''} ${m.movementType} ${m.reason}`.toLowerCase().includes(movSearch.trim().toLowerCase()))
    .slice(0, 40), [data.stockMovements, myBranch?.id, movSearch, getProduct]);

  const submit = async () => {
    if (!adjust) return;
    const delta = Number(adjust.delta);
    if (!delta) return;
    setBusy(true);
    try {
      await adjustStock(adjust.productId, adjust.type === 'in' ? Math.abs(delta) : -Math.abs(delta), adjust.type === 'in' ? (adjust.reason || 'Manual addition') : (adjust.reason || 'Manual removal'));
      setAdjust(null);
    } catch (e) {
      catchErr(e, 'Adjustment failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title={t('stock')} subtitle={myBranch?.name || 'No branch assigned'} />
      <SearchBar value={search} onChange={setSearch} placeholder="Search product, SKU or barcode..." />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'in_stock' as const, label: 'Healthy' },
        { id: 'low' as const, label: 'Low stock' }, { id: 'out' as const, label: 'Out of stock' },
      ]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Stock (${rows.length})`} />
      {rows.length === 0 ? <Empty text="No products match your search or filter" icon="archive-outline" /> : null}

      {rows.map(({ p, qty }) => (
        <Card key={p.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }} numberOfLines={1}>{p.name}</Text>
              <Text style={{ color: colors.sub, fontSize: 12 }}>
                {formatCurrency(p.sellingPrice, s)} · min {p.minimumStock}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Badge label={`${qty} ${p.baseUnit || 'units'}`} color={qty <= p.minimumStock ? colors.danger : colors.primary} soft />
              <Row>
                <Pressable onPress={() => setAdjust({ productId: p.id, type: 'in', delta: '', reason: '' })} hitSlop={8} style={{ marginLeft: 10, marginTop: 8 }}><Ionicons name="add-circle-outline" size={22} color={colors.primary} /></Pressable>
                <Pressable onPress={() => setAdjust({ productId: p.id, type: 'out', delta: '', reason: '' })} hitSlop={8} style={{ marginLeft: 10, marginTop: 8 }}><Ionicons name="remove-circle-outline" size={22} color={colors.danger} /></Pressable>
              </Row>
            </View>
          </Row>
        </Card>
      ))}

      {movements.length > 0 ? (
        <>
          <Divider />
          <SectionTitle title="Recent movements" />
          <SearchBar value={movSearch} onChange={setMovSearch} placeholder="Search product, type or reason..." />
          {movements.map((m) => {
            const p = getProduct(m.productId);
            return (
              <ListItemText key={m.id}
                title={`${p?.name || m.productId} · ${m.movementType} ${m.quantity}`}
                subtitle={`${m.reason} · ${formatDateTime(m.createdAt)}`}
                color={m.movementType.includes('out') || m.movementType === 'sale' ? colors.danger : colors.primary}
              />
            );
          })}
        </>
      ) : null}

      <Sheet visible={!!adjust} title={adjust?.type === 'in' ? 'Stock in' : 'Stock out'} onClose={() => setAdjust(null)}>
        {adjust ? (
          <>
            <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 10 }}>{getProduct(adjust.productId)?.name}</Text>
            <Input label={adjust.type === 'in' ? 'Units added' : 'Units removed'} keyboardType="numeric" value={adjust.delta} onChangeText={(t) => setAdjust({ ...adjust, delta: t })} />
            <Input label="Reason" placeholder="e.g. Restock from supplier, damaged, expiry" value={adjust.reason} onChangeText={(t) => setAdjust({ ...adjust, reason: t })} />
            <Button label="Confirm adjustment" onPress={submit} loading={busy} icon="checkmark" />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function ListItemText({ title, subtitle, color }: { title: string; subtitle: string; color: string }) {
  return (
    <Card style={{ padding: 10 }}>
      <Row>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, marginRight: 10 }} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '600', color: colors.text }} numberOfLines={1}>{title}</Text>
          <Text style={{ color: colors.sub, fontSize: 12 }}>{subtitle}</Text>
        </View>
      </Row>
    </Card>
  );
}
