import React, { useMemo, useState } from 'react';
import { View, Text, Image, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Input, Button, Row, Divider, SectionTitle, Picker, PageHeader, SearchBar, FilterChips, Empty } from '../ui';
import { api } from '../lib/api';

type Section = 'all' | 'branch' | 'appearance' | 'business' | 'numbers' | 'password';

export default function SettingsScreen() {
  const { data, saveSettings, saveUser, myBranch, user, catchErr, notify, toast, themeMode, setThemeMode } = useApp();
  const s = data.settings;
  const [form, setForm] = useState({ ...s });
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [logoMime, setLogoMime] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [myBranchId, setMyBranchId] = useState(user?.branchId || '');
  const [savingBranch, setSavingBranch] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [busyPw, setBusyPw] = useState(false);
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<Section>('all');

  const show = (id: Exclude<Section, 'all'>, words: string) => {
    if (section !== 'all' && section !== id) return false;
    const q = search.trim().toLowerCase();
    return !q || words.toLowerCase().includes(q);
  };
  const vis = {
    branch: show('branch', 'my branch assigned branch stock sales expenses credit recorded admin accounts'),
    appearance: show('appearance', 'appearance light dark theme how the app looks device'),
    business: show('business', 'business details company logo name address phone email'),
    numbers: show('numbers', 'numbers preferences tax rate currency low stock threshold receipt footer'),
    password: show('password', 'my password current new confirm change security'),
  };
  const anyShown = Object.values(vis).some(Boolean);

  const fp = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  const pickLogo = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
      if (!res.canceled && res.assets[0]) {
        setLogoUri(res.assets[0].uri);
        setLogoMime(res.assets[0].mimeType);
      }
    } catch (e) {
      catchErr(e, 'Could not open the photo library');
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      let next: typeof form = { ...form };
      if (logoUri) {
        const url = await api.uploadImage(logoUri, 'logo.jpg', 'logo', logoMime);
        next = { ...next, logoUrl: url };
      }
      await saveSettings({ ...next, taxRate: Number(form.taxRate) || 0, lowStockThreshold: Number(form.lowStockThreshold) || 0 });
      setLogoUri(null);
    } catch (e) {
      catchErr(e, 'Could not save settings');
    } finally {
      setBusy(false);
    }
  };

  const assignMyBranch = async () => {
    if (!user) return;
    setSavingBranch(true);
    try {
      await saveUser({ ...user, branchId: myBranchId || null } as any);
      notify(`Branch changed to ${data.branches.find((b) => b.id === myBranchId)?.name || 'none'}.`);
    } catch (e) {
      catchErr(e, 'Could not update your branch');
    } finally {
      setSavingBranch(false);
    }
  };

  const changePw = async () => {
    if (!user) return;
    if (newPw.length < 4) { toast('New password must be at least 4 characters'); return; }
    if (newPw !== newPw2) { toast('New passwords do not match'); return; }
    setBusyPw(true);
    try {
      await api.changePassword(user.id, curPw, newPw);
      setCurPw(''); setNewPw(''); setNewPw2('');
      notify('Password updated. Use the new password at next sign-in.');
    } catch (e) {
      catchErr(e, 'Could not change password');
    } finally {
      setBusyPw(false);
    }
  };

  return (
    <Screen>
      <PageHeader title="Settings" subtitle={s.businessName} />
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{s.businessName}</Text>
            <Text style={{ color: colors.sub, fontSize: 12 }}>{myBranch?.name || 'No branch'} · signed in as {user?.username}</Text>
          </View>
          {s.logoUrl || logoUri ? (
            <Image source={{ uri: logoUri || s.logoUrl }} style={{ width: 56, height: 56, borderRadius: 12 }} resizeMode="contain" />
          ) : null}
        </Row>
      </Card>
      <SearchBar value={search} onChange={setSearch} placeholder="Search settings..." />
      <FilterChips items={[
        { id: 'all' as const, label: 'All' }, { id: 'branch' as const, label: 'Branch' },
        { id: 'appearance' as const, label: 'Appearance' }, { id: 'business' as const, label: 'Business' },
        { id: 'numbers' as const, label: 'Numbers' }, { id: 'password' as const, label: 'Password' },
      ]} value={section} onChange={setSection} />
      {!anyShown ? <Empty text="No settings match your search" icon="settings-outline" /> : null}

      {vis.branch ? (
      <>
      <SectionTitle title="My branch" />
      <Card style={{ justifyContent: undefined }}>
        <Text style={{ color: colors.sub, fontSize: 13, marginBottom: 8 }}>
          Stock, sales, expenses and credit are recorded against your assigned branch. Admin accounts can use any branch.
        </Text>
        <Picker
          label="Assigned branch"
          value={myBranchId}
          options={[{ label: 'No branch', value: '' }, ...data.branches.map((b) => ({ label: b.name, value: b.id }))]}
          onChange={setMyBranchId}
        />
        <Button label="Save my branch" variant="outline" icon="git-branch-outline" onPress={assignMyBranch} loading={savingBranch} />
      </Card>

      </>
      ) : null}

      {vis.appearance ? (
      <>
      <SectionTitle title="Appearance" />
      <Card style={{ justifyContent: undefined }}>
        <Text style={{ color: colors.sub, fontSize: 13, marginBottom: 8 }}>Choose how the app looks on this device.</Text>
        <Row>
          {(['light', 'dark'] as const).map((m) => (
            <Pressable key={m} onPress={() => setThemeMode(m)}
              style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', marginHorizontal: 3, backgroundColor: themeMode === m ? colors.primary : colors.bg, borderWidth: 1, borderColor: themeMode === m ? colors.primary : colors.border }}>
              <Ionicons name={m === 'light' ? 'sunny-outline' : 'moon-outline'} size={16} color={themeMode === m ? '#fff' : colors.text} />
              <Text style={{ color: themeMode === m ? '#fff' : colors.text, fontWeight: '700', fontSize: 12, marginTop: 2, textTransform: 'capitalize' }}>{m}</Text>
            </Pressable>
          ))}
        </Row>
      </Card>
      <Divider />

      </>
      ) : null}

      {vis.business ? (
      <>
      <SectionTitle title="Business details" />
      <Card style={{ justifyContent: undefined }}>
        <Button label="Change company logo" variant="outline" icon="image-outline" onPress={pickLogo} />
        {logoUri ? <Text style={{ color: colors.primary, marginTop: 6 }}>New logo selected — will upload on save.</Text> : null}
        <Input label="Business name" value={form.businessName} onChangeText={(t) => fp('businessName', t)} />
        <Input label="Address" value={form.businessAddress} onChangeText={(t) => fp('businessAddress', t)} multiline />
        <Row>
          <View style={{ flex: 1, marginRight: 8 }}><Input label="Phone" value={form.businessPhone} onChangeText={(t) => fp('businessPhone', t)} /></View>
          <View style={{ flex: 1 }}><Input label="Email" value={form.businessEmail} onChangeText={(t) => fp('businessEmail', t)} /></View>
        </Row>
      </Card>

      </>
      ) : null}

      {vis.numbers ? (
      <>
      <SectionTitle title="Numbers & preferences" />
      <Card>
        <Row>
          <View style={{ flex: 1, marginRight: 8 }}><Input label="Tax rate (%)" keyboardType="numeric" value={String(form.taxRate)} onChangeText={(t) => fp('taxRate', t)} /></View>
          <View style={{ flex: 1 }}><Input label="Currency" value={form.currency} onChangeText={(t) => fp('currency', t)} /></View>
        </Row>
        <Input label="Low stock threshold" keyboardType="numeric" value={String(form.lowStockThreshold)} onChangeText={(t) => fp('lowStockThreshold', t)} />
        <Input label="Receipt footer" value={form.receiptFooter} onChangeText={(t) => fp('receiptFooter', t)} multiline />
      </Card>

      <Button label={busy ? 'Saving...' : 'Save settings'} onPress={save} loading={busy} icon="checkmark" />
      </>
      ) : null}
      <Divider />

      {vis.password ? (
      <>
      <SectionTitle title="My password" />
      <Card style={{ justifyContent: undefined }}>
        <Input label="Current password" value={curPw} onChangeText={setCurPw} secureTextEntry />
        <Input label="New password" value={newPw} onChangeText={setNewPw} secureTextEntry />
        <Input label="Confirm new password" value={newPw2} onChangeText={setNewPw2} secureTextEntry />
        <Button label="Change password" variant="outline" icon="key-outline" onPress={changePw} loading={busyPw} />
      </Card>
      </>
      ) : null}
      <Divider />
      <Card>
        <Text style={{ color: colors.sub, fontSize: 13 }}>
          These settings apply across every branch and device since all data lives in the cloud.
        </Text>
      </Card>
    </Screen>
  );
}