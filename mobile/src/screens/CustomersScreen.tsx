import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, Badge } from '../ui';
import { formatCurrency } from '../lib/format';
import { uid } from '../lib/api';

export default function CustomersScreen() {
  const { data, saveCustomer, catchErr, toast } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ name: '', phone: '', email: '', address: '' });
  const [busy, setBusy] = useState(false);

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
      <SectionTitle title={`Customers (${data.customers.length})`} action={
        <Button label="Add" variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ name: '', phone: '', email: '', address: '' }); setOpen(true); }} />
      } />
      {data.customers.length === 0 ? <Empty text="No customers yet" icon="people-outline" /> : null}
      {data.customers.map((c) => (
        <Card key={c.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{c.name}</Text>
              <Text style={{ color: colors.sub, fontSize: 12 }}>{c.phone}{c.address ? ` · ${c.address}` : ''}</Text>
            </View>
            <Badge label={`Credit ${formatCurrency(c.creditBalance, s)}`} color={c.creditBalance > 0 ? colors.danger : colors.primary} soft />
          </Row>
          <Text style={{ color: colors.primary, fontWeight: '700', marginTop: 6 }} onPress={() => { setEditing(c.id); setForm(c); setOpen(true); }}>Edit</Text>
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit customer' : 'New customer'} onClose={() => setOpen(false)}>
        <Input label="Name *" value={form.name || ''} onChangeText={(t) => setForm({ ...form, name: t })} />
        <Input label="Phone" value={form.phone || ''} onChangeText={(t) => setForm({ ...form, phone: t })} />
        <Input label="Email" value={form.email || ''} onChangeText={(t) => setForm({ ...form, email: t })} />
        <Input label="Address" value={form.address || ''} onChangeText={(t) => setForm({ ...form, address: t })} multiline />
        <Button label="Save" onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}