import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, SearchBar, FilterChips, PageHeader } from '../ui';
import { uid } from '../lib/api';

import { useT } from '../lib/i18n';
export default function SuppliersScreen() {
  
  const t = useT();const { data, saveSupplier, catchErr, toast } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'phone' | 'email'>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ name: '', contactPerson: '', phone: '', email: '', address: '' });
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => data.suppliers.filter((c) => {
    const q = search.trim().toLowerCase();
    const mq = !q || [c.name, c.contactPerson, c.phone, c.email, c.address].some((v) => String(v || '').toLowerCase().includes(q));
    const mf = filter === 'all' || (filter === 'phone' ? !!c.phone : !!c.email);
    return mq && mf;
  }).sort((a, b) => a.name.localeCompare(b.name)), [data.suppliers, search, filter]);

  const save = async () => {
    if (!form.name.trim()) { toast('Supplier name is required'); return; }
    setBusy(true);
    try {
      await saveSupplier({ id: editing || uid('sup'), ...form, isActive: true, createdAt: editing ? (data.suppliers.find((x) => x.id === editing)?.createdAt || new Date().toISOString()) : new Date().toISOString() });
      setOpen(false);
      setForm({ name: '', contactPerson: '', phone: '', email: '', address: '' });
    } catch (e) {
      catchErr(e, 'Could not save supplier');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title={t('suppliers')} subtitle={`${data.suppliers.length} suppliers`} right={
        <Button label={t('add')} variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ name: '', contactPerson: '', phone: '', email: '', address: '' }); setOpen(true); }} />
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search name, phone, contact..." />
      <FilterChips items={[{ id: 'all' as const, label: t('all') }, { id: 'phone' as const, label: 'Has phone' }, { id: 'email' as const, label: 'Has email' }]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Results (${list.length})`} />
      {list.length === 0 ? <Empty text="No suppliers match your search" icon="card-outline" /> : null}
      {list.map((c) => (
        <Card key={c.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{c.name}</Text>
            <Pressable onPress={() => { setEditing(c.id); setForm(c); setOpen(true); }} hitSlop={10}>
              <Ionicons name="create-outline" size={19} color={colors.primary} />
            </Pressable>
          </Row>
          <Text style={{ color: colors.sub, fontSize: 12, marginTop: 3 }}>
            {c.contactPerson ? `${c.contactPerson} · ` : ''}{c.phone}{c.email ? ` · ${c.email}` : ''}
          </Text>
          {c.address ? <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>{c.address}</Text> : null}
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit supplier' : 'New supplier'} onClose={() => setOpen(false)}>
        <Input label="Name *" value={form.name || ''} onChangeText={(t) => setForm({ ...form, name: t })} />
        <Input label="Contact person" value={form.contactPerson || ''} onChangeText={(t) => setForm({ ...form, contactPerson: t })} />
        <Input label="Phone" value={form.phone || ''} onChangeText={(t) => setForm({ ...form, phone: t })} />
        <Input label="Email" value={form.email || ''} onChangeText={(t) => setForm({ ...form, email: t })} />
        <Input label="Address" value={form.address || ''} onChangeText={(t) => setForm({ ...form, address: t })} multiline />
        <Button label={t('save')} onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}
