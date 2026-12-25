import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { api, uid, QuickSaleButton } from '../lib/api';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, Picker, SectionTitle, Empty, Badge, SearchBar, FilterChips, PageHeader, InfoBanner, Divider, ConfirmModal } from '../ui';

const COLORS = ['emerald', 'blue', 'orange', 'purple', 'red', 'cyan'];
const COLOR_HEX: Record<string, string> = {
  emerald: '#0f766e', blue: '#1e3a5f', orange: '#c2410c', purple: '#6d28d9', red: '#b91c1c', cyan: '#0e7490',
};
type Filter = 'all' | 'active' | 'disabled';

import { useT } from '../lib/i18n';
export default function QuickSalesScreen() {
  
  const t = useT();const { data, user, catchErr, toast, refresh } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [color, setColor] = useState('emerald');
  const [scope, setScope] = useState('all');
  const [items, setItems] = useState<{ productId: string; quantity: string }[]>([{ productId: '', quantity: '1' }]);
  const [busy, setBusy] = useState(false);
  const [delId, setDelId] = useState<string | null>(null);

  const activeProducts = data.products.filter((p) => p.isActive);
  const productOptions = activeProducts.map((p) => ({ label: p.name, value: p.id }));
  const branchOptions = [{ label: 'All branches', value: 'all' }, ...data.branches.filter((b) => b.isActive).map((b) => ({ label: b.name, value: b.id }))];

  const filtered = useMemo(() => data.quickSaleButtons.filter((q) => {
    const qtext = search.trim().toLowerCase();
    const mq = !qtext || q.label.toLowerCase().includes(qtext) ||
      q.items.some((i) => data.products.find((p) => p.id === i.productId)?.name.toLowerCase().includes(qtext));
    const mf = filter === 'all' ? true : filter === 'active' ? q.isActive : !q.isActive;
    return mq && mf;
  }), [data.quickSaleButtons, data.products, search, filter]);

  const openNew = () => {
    setEditing(null); setLabel(''); setColor('emerald'); setScope('all');
    setItems([{ productId: activeProducts[0]?.id || '', quantity: '1' }]); setOpen(true);
  };
  const openEdit = (q: QuickSaleButton) => {
    setEditing(q.id); setLabel(q.label); setColor(q.color); setScope(q.branchScope);
    setItems(q.items.map((i) => ({ productId: i.productId, quantity: String(i.quantity) }))); setOpen(true);
  };
  const save = async () => {
    const valid = items.filter((i) => i.productId && Number(i.quantity) > 0);
    if (!label.trim()) { toast('Enter a button label'); return; }
    if (valid.length === 0) { toast('Add at least one product with quantity > 0'); return; }
    setBusy(true);
    try {
      const existing = data.quickSaleButtons.find((q) => q.id === editing);
      const button: QuickSaleButton = {
        id: editing || uid('qb'), label: label.trim(), color, branchScope: scope,
        items: valid.map((i) => ({ productId: i.productId, quantity: Number(i.quantity) })),
        isActive: existing ? existing.isActive : true,
        createdBy: existing?.createdBy || user?.id || '',
        createdAt: existing?.createdAt || new Date().toISOString(),
      };
      await api.saveQuickSaleButton(button);
      await refresh();
      setOpen(false);
      toast('Quick sale button saved', 'success');
    } catch (e) {
      catchErr(e, 'Could not save quick sale button');
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (q: QuickSaleButton) => {
    try { await api.saveQuickSaleButton({ ...q, isActive: !q.isActive }); await refresh(); }
    catch (e) { catchErr(e, 'Could not update button'); }
  };
  const remove = async () => {
    if (!delId) return;
    try { await api.deleteQuickSaleButton(delId); await refresh(); setDelId(null); toast('Button removed'); }
    catch (e) { catchErr(e, 'Could not remove button'); }
  };

  return (
    <Screen>
      <PageHeader title="Quick Sale Buttons" subtitle="One-tap preset baskets at the till" right={
        <Button label={t('add')} variant="outline" icon="add" onPress={openNew} />
      } />
      <InfoBanner text="Cashiers tap these buttons in POS to add several products at once. Stock is deducted when the sale is completed." />
      <SearchBar value={search} onChange={setSearch} placeholder="Search buttons or products..." />
      <FilterChips items={[{ id: 'all' as const, label: t('all') }, { id: 'active' as const, label: 'Active' }, { id: 'disabled' as const, label: 'Disabled' }]} value={filter} onChange={setFilter} />

      <SectionTitle title={`Buttons (${filtered.length})`} />
      {filtered.length === 0 ? <Empty text="No quick sale buttons yet" icon="flash-outline" /> : null}
      {filtered.map((q) => (
        <Card key={q.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row>
              <View style={{ backgroundColor: COLOR_HEX[q.color] || colors.primary, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, marginRight: 10 }}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{q.label}</Text>
              </View>
              <Badge label={q.isActive ? 'Active' : 'Off'} color={q.isActive ? '#0f766e' : colors.muted} soft />
            </Row>
            <Row>
              <Pressable onPress={() => toggle(q)} hitSlop={8} style={{ marginRight: 12 }}>
                <Ionicons name={q.isActive ? 'eye-outline' : 'eye-off-outline'} size={19} color={colors.sub} />
              </Pressable>
              <Pressable onPress={() => openEdit(q)} hitSlop={8} style={{ marginRight: 12 }}>
                <Ionicons name="create-outline" size={19} color={colors.primary} />
              </Pressable>
              <Pressable onPress={() => setDelId(q.id)} hitSlop={8}>
                <Ionicons name="trash-outline" size={19} color={colors.danger} />
              </Pressable>
            </Row>
          </Row>
          <View style={{ marginTop: 10 }}>
            {q.items.map((i, idx) => {
              const p = data.products.find((x) => x.id === i.productId);
              return (
                <Text key={idx} style={{ color: colors.sub, fontSize: 12, marginBottom: 2 }}>
                  • {i.quantity} × {p?.name || 'Unknown product'}
                </Text>
              );
            })}
          </View>
          <Text style={{ color: colors.muted, fontSize: 11, marginTop: 6 }}>
            Scope: {q.branchScope === 'all' ? 'All branches' : data.branches.find((b) => b.id === q.branchScope)?.name || q.branchScope}
          </Text>
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit quick sale' : 'New quick sale'} onClose={() => setOpen(false)}>
        <Card style={{ borderWidth: 0, padding: 0 }}>
          <Input label="Button label *" value={label} onChangeText={setLabel} placeholder="e.g. Combo Meal" />
          <Picker label="Branch scope" value={scope} options={branchOptions} onChange={setScope} />
          <Text style={{ color: colors.sub, fontSize: 12, fontWeight: '700', marginBottom: 6 }}>Button colour</Text>
          <Row style={{ marginBottom: 12 }}>
            {COLORS.map((c) => (
              <Pressable key={c} onPress={() => setColor(c)}
                style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: COLOR_HEX[c], marginRight: 8, borderWidth: color === c ? 3 : 0, borderColor: colors.text }} />
            ))}
          </Row>
          <Divider />
          <SectionTitle title="Products in this button" action={
            <Pressable onPress={() => setItems((l) => [...l, { productId: activeProducts[0]?.id || '', quantity: '1' }])}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>+ Add product</Text>
            </Pressable>
          } />
          {items.map((it, idx) => (
            <Card key={idx} style={{ padding: 10, marginBottom: 8 }}>
              <Row>
                <View style={{ flex: 2, marginRight: 8 }}>
                  <Picker label="Product" value={it.productId} options={productOptions} onChange={(v) => setItems((l) => l.map((x, i) => i === idx ? { ...x, productId: v } : x))} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input label="Qty" keyboardType="decimal-pad" value={it.quantity} onChangeText={(t) => setItems((l) => l.map((x, i) => i === idx ? { ...x, quantity: t } : x))} />
                </View>
                {items.length > 1 ? (
                  <Pressable onPress={() => setItems((l) => l.filter((_, i) => i !== idx))} hitSlop={8} style={{ marginTop: 18 }}>
                    <Ionicons name="trash-outline" size={18} color={colors.danger} />
                  </Pressable>
                ) : null}
              </Row>
            </Card>
          ))}
          <Button label="Save button" onPress={save} loading={busy} icon="checkmark" />
        </Card>
      </Sheet>

      <ConfirmModal visible={!!delId} title="Delete quick sale button?" message="This button will disappear from the POS till. Sales already recorded stay in history."
        confirmLabel="Delete" onCancel={() => setDelId(null)} onConfirm={remove} />
    </Screen>
  );
}
