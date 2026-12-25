import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Badge, Empty, Picker, SearchBar, FilterChips, PageHeader } from '../ui';
import { uid } from '../lib/api';
import { formatDateTime } from '../lib/format';

type Filter = 'all' | 'admin' | 'cashier' | 'active' | 'inactive';

import { useT } from '../lib/i18n';
export default function UsersScreen() {
  
  const t = useT();const { data, saveUser, catchErr, toast, user } = useApp();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const reset = () => { setOpen(false); setEditing(null); setForm({}); setPassword(''); };
  const list = useMemo(() => data.users.filter((u) => {
    const q = search.trim().toLowerCase();
    const mq = !q || `${u.firstName} ${u.lastName} ${u.username} ${u.email} ${data.branches.find((b) => b.id === u.branchId)?.name || ''}`.toLowerCase().includes(q);
    const mf =
      filter === 'all' ? true :
      filter === 'active' ? u.isActive :
      filter === 'inactive' ? !u.isActive : u.role === filter;
    return mq && mf;
  }).sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`)), [data.users, data.branches, search, filter]);

  const save = async () => {
    if (!form.username) { toast('Username is required'); return; }
    if (!editing && !password) { toast('Password is required for a new user'); return; }
    setBusy(true);
    try {
      const u = {
        id: editing || uid('usr'), username: form.username, email: form.email || '',
        firstName: form.firstName || '', lastName: form.lastName || '',
        role: form.role === 'admin' ? 'admin' : 'cashier',
        branchId: form.branchId || null, isActive: form.isActive !== false,
        createdAt: editing ? data.users.find((x) => x.id === editing)?.createdAt || new Date().toISOString() : new Date().toISOString(),
      };
      await saveUser(u as any, password && password !== '__reset__' ? password : undefined);
      reset();
    } catch (e) {
      catchErr(e, 'Could not save user');
    } finally {
      setBusy(false);
    }
  };

  const branchOptions = [{ label: 'No branch', value: '' }, ...data.branches.map((b) => ({ label: b.name, value: b.id }))];

  return (
    <Screen>
      <PageHeader title={t('users')} subtitle={`${list.length} of ${data.users.length} accounts`} right={
        <Button label={t('add')} variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ role: 'cashier' }); setOpen(true); }} />
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search name, username or branch..." />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'admin' as const, label: 'Admins' },
        { id: 'cashier' as const, label: 'Cashiers' }, { id: 'active' as const, label: 'Active' },
        { id: 'inactive' as const, label: 'Inactive' },
      ]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Results (${list.length})`} />
      {list.length === 0 ? <Empty text="No users match your search" icon="people-outline" /> : null}
      {list.map((u) => (
        <Card key={u.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{u.firstName} {u.lastName} ({u.username})</Text>
              <Text style={{ color: colors.sub, fontSize: 12 }}>
                {data.branches.find((b) => b.id === u.branchId)?.name || 'No branch'} · {formatDateTime(u.createdAt)}
              </Text>
            </View>
            <Badge label={u.role} color={u.role === 'admin' ? colors.info : colors.primary} soft />
          </Row>
          <Row style={{ marginTop: 8 }}>
            {u.id !== user?.id ? (
              <PressableT label={u.isActive ? 'Deactivate' : 'Activate'} color={colors.danger}
                onPress={async () => { try { await saveUser({ ...u, isActive: !u.isActive } as any); } catch (e) { catchErr(e, 'Could not update user'); } }} />
            ) : null}
            <PressableT label={t('edit')} color={colors.primary} onPress={() => { setEditing(u.id); setForm(u); setOpen(true); }} />
            <PressableT label="Reset password" color={colors.warning} onPress={() => { setEditing(u.id); setForm(u); setOpen(true); setPassword('__reset__'); }} />
          </Row>
        </Card>
      ))}

      <Sheet visible={open} title={editing ? 'Edit user' : 'New user'} onClose={reset}>
        <Input label="Username *" value={form.username || ''} onChangeText={(t) => setForm({ ...form, username: t })} autoCapitalize="none" />
        <Row>
          <View style={{ flex: 1, marginRight: 8 }}><Input label="First name" value={form.firstName || ''} onChangeText={(t) => setForm({ ...form, firstName: t })} /></View>
          <View style={{ flex: 1 }}><Input label="Last name" value={form.lastName || ''} onChangeText={(t) => setForm({ ...form, lastName: t })} /></View>
        </Row>
        <Input label="Email" value={form.email || ''} onChangeText={(t) => setForm({ ...form, email: t })} />
        <Picker label="Role" value={form.role || 'cashier'} options={[{ label: 'Cashier', value: 'cashier' }, { label: 'Admin', value: 'admin' }]} onChange={(v) => setForm({ ...form, role: v })} />
        <Picker label="Branch" value={form.branchId || ''} options={branchOptions} onChange={(v) => setForm({ ...form, branchId: v })} />
        <Input label={editing && password === '__reset__' ? 'New password' : 'Password * (new users)'}
          value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
        <Button label="Save user" onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}

function PressableT({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return <Text style={{ color, fontWeight: '700', marginRight: 14 }} onPress={onPress}>{label}</Text>;
}
