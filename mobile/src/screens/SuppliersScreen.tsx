import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty } from '../ui';
import { uid } from '../lib/api';

export default function SuppliersScreen() {
  const { data, saveSupplier, catchErr, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ name: '', contactPerson: '', phone: '', email: '', address: '' });
  const [busy, setBusy] = useState(false);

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
      <SectionTitle title={`Suppliers (${data.suppliers.length})`} action={
        <Button label="Add" variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ name: '', contactPerson: '', phone: '', email: '', address: '' }); setOpen(true); }} />
      } />
      {data.suppliers.length === 0 ? <Empty text="No suppliers yet" icon="card-outline" /> : null}
      {data.suppliers.map((c) => (
        <Card key={c.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{c.name}</Text>
            <Text style={{ color: colors.primary, fontWeight: '700' }} onPress={() => { setEditing(c.id); setForm(c); setOpen(true); }}>Edit</Text>
          </Row>
          <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>
            {c.contactPerson ? `${c.contactPerson} · ` : ''}{c.phone}{c.email ? ` · ${c.email}` : ''}
          </Text>
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit supplier' : 'New supplier'} onClose={() => setOpen(false)}>
        <Input label="Name *" value={form.name || ''} onChangeText={(t) => setForm({ ...form, name: t })} />
        <Input label="Contact person" value={form.contactPerson || ''} onChangeText={(t) => setForm({ ...form, contactPerson: t })} />
        <Input label="Phone" value={form.phone || ''} onChangeText={(t) => setForm({ ...form, phone: t })} />
        <Input label="Email" value={form.email || ''} onChangeText={(t) => setForm({ ...form, email: t })} />
        <Input label="Address" value={form.address || ''} onChangeText={(t) => setForm({ ...form, address: t })} multiline />
        <Button label="Save" onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}