import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Badge, SearchBar, FilterChips, PageHeader } from '../ui';
import { formatCurrency } from '../lib/format';
import { uid } from '../lib/api';

type Filter = 'all' | 'owing' | 'active' | 'inactive';

import { useT } from '../lib/i18n';
export default function CustomersScreen() {
  
  const t = useT();const { data, saveCustomer, catchErr, toast } = useApp();
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ name: '', phone: '', email: '', address: '' });
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => data.customers.filter((c) => {
    const q = search.trim().toLowerCase();
    const mq = !q || [c.name, c.phone, c.email, c.address].some((v) => String(v || '').toLowerCase().includes(q));
    const mf =
      filter === 'all' ? true :
      filter === 'owing' ? c.creditBalance > 0 :
      filter === 'active' ? c.isActive : !c.isActive;
    return mq && mf;
  }).sort((a, b) => a.name.localeCompare(b.name)), [data.customers, search, filter]);

  const save = async () => {
    if (!form.name.trim()) { toast('Customer name is required'); return; }
    setBusy(true);
    try {
      await saveCustomer({
        id: editing || uid('cus'), name: form.name.trim(), phone: form.phone || '', email: form.email || '',
        address: form.address || '', isActive: editing ? (data.customers.find((c) => c.id === editing)?.isActive ?? true) : true,
        creditBalance: editing ? data.customers.find((c) => c.id === editing)?.creditBalance || 0 : 0,
        totalPurchases: editing ? data.customers.find((c) => c.id === editing)?.totalPurchases || 0 : 0,
        createdAt: editing ? data.customers.find((c) => c.id === editing)?.createdAt || new Date().toISOString() : new Date().toISOString(),
      });
      setOpen(false);
      setForm({ name: '', phone: '', email: '', address: '' });
    } catch (e) {
      catchErr(e, 'Could not save customer');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title={t('customers')} subtitle={`${data.customers.length} customers`} right={
        <Button label={t('add')} variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ name: '', phone: '', email: '', address: '' }); setOpen(true); }} />
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search name, phone, address..." />
      <FilterChips items={[{ id: 'all' as const, label: t('all') }, { id: 'owing' as const, label: 'Has credit' }, { id: 'active' as const, label: 'Active' }, { id: 'inactive' as const, label: 'Inactive' }]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Results (${list.length})`} />
      {list.length === 0 ? <Empty text="No customers match your search" icon="people-outline" /> : null}
      {list.map((c) => (
        <Card key={c.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text, fontSize: 15 }}>{c.name}</Text>
              <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>{c.phone}{c.address ? ` · ${c.address}` : ''}</Text>
            </View>
            <Badge label={`Credit ${formatCurrency(c.creditBalance, s)}`} color={c.creditBalance > 0 ? colors.danger : colors.primary} soft />
          </Row>
          <Pressable onPress={() => { setEditing(c.id); setForm(c); setOpen(true); }} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>Edit customer</Text>
          </Pressable>
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit customer' : 'New customer'} onClose={() => setOpen(false)}>
        <Input label="Name *" value={form.name || ''} onChangeText={(t) => setForm({ ...form, name: t })} />
        <Input label="Phone" value={form.phone || ''} onChangeText={(t) => setForm({ ...form, phone: t })} />
        <Input label="Email" value={form.email || ''} onChangeText={(t) => setForm({ ...form, email: t })} />
        <Input label="Address" value={form.address || ''} onChangeText={(t) => setForm({ ...form, address: t })} multiline />
        <Button label={t('save')} onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}
