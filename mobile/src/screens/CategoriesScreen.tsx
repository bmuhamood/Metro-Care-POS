import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Empty, SearchBar, FilterChips, PageHeader, Badge } from '../ui';
import { uid } from '../lib/api';

import { useT } from '../lib/i18n';
export default function CategoriesScreen() {
  
  const t = useT();const { data, saveCategory, catchErr, toast } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; description: string }>({ name: '', description: '' });
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => data.categories.filter((c) =>
    (!search.trim() || c.name.toLowerCase().includes(search.toLowerCase()) || c.description.toLowerCase().includes(search.toLowerCase())) &&
    (filter === 'all' || (filter === 'active') === c.isActive)
  ).sort((a, b) => a.name.localeCompare(b.name)), [data.categories, search, filter]);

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
      <PageHeader title={t('categories')} subtitle={`${data.categories.length} categories`} right={
        <Button label={t('add')} variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ name: '', description: '' }); setOpen(true); }} />
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search categories..." />
      <FilterChips items={[{ id: 'all' as const, label: t('all') }, { id: 'active' as const, label: 'Active' }, { id: 'inactive' as const, label: 'Inactive' }]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Results (${list.length})`} />
      {list.length === 0 ? <Empty text="No categories match your search" icon="pricetags-outline" /> : null}
      {list.map((c) => (
        <Card key={c.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{c.name}</Text>
            <Badge label={c.isActive ? 'Active' : 'Off'} color={c.isActive ? colors.primary : colors.muted} soft />
            <Pressable onPress={() => { setEditing(c.id); setForm({ name: c.name, description: c.description }); setOpen(true); }} hitSlop={10} style={{ marginLeft: 10 }}>
              <Ionicons name="create-outline" size={19} color={colors.primary} />
            </Pressable>
          </Row>
          {c.description ? <Text style={{ color: colors.sub, fontSize: 13, marginTop: 4 }}>{c.description}</Text> : null}
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit category' : 'New category'} onClose={() => setOpen(false)}>
        <Input label="Name *" value={form.name} onChangeText={(t) => setForm({ ...form, name: t })} />
        <Input label="Description" value={form.description} onChangeText={(t) => setForm({ ...form, description: t })} multiline />
        <Button label={t('save')} onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}
