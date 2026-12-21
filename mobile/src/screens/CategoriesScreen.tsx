import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty } from '../ui';
import { uid } from '../lib/api';

export default function CategoriesScreen() {
  const { data, saveCategory, catchErr, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; description: string }>({ name: '', description: '' });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!form.name.trim()) { toast('Category name is required'); return; }
    setBusy(true);
    try {
      await saveCategory({
        id: editing || uid('cat'), name: form.name.trim(), description: form.description.trim(),
        isActive: editing ? (data.categories.find((c) => c.id === editing)?.isActive ?? true) : true,
      });
      setOpen(false);
      setForm({ name: '', description: '' });
    } catch (e) {
      catchErr(e, 'Could not save category');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <SectionTitle title={`Categories (${data.categories.length})`} action={
        <Button label="Add" variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ name: '', description: '' }); setOpen(true); }} />
      } />
      {data.categories.length === 0 ? <Empty text="No categories yet" icon="pricetags-outline" /> : null}
      {data.categories.map((c) => (
        <Card key={c.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{c.name}</Text>
            <Text style={{ color: colors.primary, fontWeight: '700' }} onPress={() => { setEditing(c.id); setForm({ name: c.name, description: c.description }); setOpen(true); }}>Edit</Text>
          </Row>
          {c.description ? <Text style={{ color: colors.sub, fontSize: 13, marginTop: 2 }}>{c.description}</Text> : null}
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit category' : 'New category'} onClose={() => setOpen(false)}>
        <Input label="Name *" value={form.name} onChangeText={(t) => setForm({ ...form, name: t })} />
        <Input label="Description" value={form.description} onChangeText={(t) => setForm({ ...form, description: t })} multiline />
        <Button label="Save" onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}