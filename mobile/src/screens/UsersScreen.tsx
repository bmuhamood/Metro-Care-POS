import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Badge, Empty, Picker } from '../ui';
import { uid } from '../lib/api';
import { formatDateTime } from '../lib/format';

export default function UsersScreen() {
  const { data, saveUser, catchErr, toast, user } = useApp();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);

  const reset = () => { setOpen(false); setEditing(null); setForm({}); setPassword(''); };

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
      <SectionTitle title={`Users (${data.users.length})`} action={
        <Button label="Add user" variant="outline" icon="add" onPress={() => { setEditing(null); setForm({ role: 'cashier' }); setOpen(true); }} />
      } />
      {data.users.length === 0 ? <Empty text="No users" icon="people-outline" /> : null}
      {data.users.map((u) => (
        <Card key={u.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{u.firstName} {u.lastName} ({u.username})</Text>
              <Text style={{ color: colors.sub, fontSize: 12 }}>{data.branches.find((b) => b.id === u.branchId)?.name || 'No branch'} · {formatDateTime(u.createdAt)}</Text>
            </View>
            <Badge label={u.role} color={u.role === 'admin' ? colors.info : colors.primary} soft />
          </Row>
          <Row style={{ marginTop: 8 }}>
            {u.id !== user?.id ? (
              <PressableT label={u.isActive ? 'Deactivate' : 'Activate'} color={colors.danger}
                onPress={() => saveUser({ ...u, isActive: !u.isActive } as any)} />
            ) : null}
            <PressableT label="Edit" color={colors.primary} onPress={() => { setEditing(u.id); setForm(u); setOpen(true); }} />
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
        <Input label={editing && password === '__reset__' ? 'New password (forgot your password? set a new one)' : 'Password * (new users)'}
          value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
        <Button label="Save user" onPress={save} loading={busy} icon="checkmark" />
      </Sheet>
    </Screen>
  );
}

function PressableT({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <Text style={{ color, fontWeight: '700', marginRight: 14 }} onPress={onPress}>{label}</Text>
  );
}