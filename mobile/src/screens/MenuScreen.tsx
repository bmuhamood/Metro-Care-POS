import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Screen, Card, Row, Badge, SearchBar, FilterChips, PageHeader } from '../ui';

type Dest = { key: keyof RootStackParamList; label: string; icon: keyof typeof Ionicons.glyphMap; module: string; badge?: string; group: string };
type Filter = 'all' | 'sales' | 'catalog' | 'stock' | 'finance' | 'admin';

export default function MenuScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { hasPerm, data, user, logout, myBranch, subscriptionWarning } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const items: Dest[] = [
    { key: 'Products', label: 'Products', icon: 'cube-outline', module: 'products', group: 'catalog' },
    { key: 'QuickSales', label: 'Quick Sale Buttons', icon: 'flash-outline', module: 'products', group: 'sales' },
    { key: 'Categories', label: 'Categories', icon: 'pricetags-outline', module: 'products', group: 'catalog' },
    { key: 'Suppliers', label: 'Suppliers', icon: 'card-outline', module: 'suppliers', group: 'catalog' },
    { key: 'Customers', label: 'Customers', icon: 'people-outline', module: 'customers', group: 'sales' },
    { key: 'Stocks', label: 'Stock & Adjustments', icon: 'archive-outline', module: 'stock', group: 'stock' },
    { key: 'StockRequests', label: 'Stock Requests', icon: 'cart-outline', module: 'stock', group: 'stock' },
    { key: 'Transfers', label: 'Transfers', icon: 'swap-horizontal-outline', module: 'transfers', group: 'stock' },
    { key: 'Expenses', label: 'Expenses', icon: 'wallet-outline', module: 'expenses', group: 'finance' },
    { key: 'Credits', label: 'Credits', icon: 'card-outline', module: 'credits', group: 'finance' },
    { key: 'Capital', label: 'Capital', icon: 'trending-up-outline', module: 'capital', group: 'finance' },
    { key: 'Reports', label: 'Reports', icon: 'bar-chart-outline', module: 'reports', group: 'finance' },
    { key: 'Notifications', label: 'Notifications', icon: 'notifications-outline', module: 'notifications', badge: String(data.notifications.filter((n) => !n.isRead).length || ''), group: 'admin' },
    { key: 'Subscription', label: 'Subscription & Payment', icon: 'shield-checkmark-outline', module: 'settings', group: 'admin' },
    { key: 'Settings', label: 'Settings', icon: 'settings-outline', module: 'settings', group: 'admin' },
  ];
  if (user?.role === 'admin') {
    items.push({ key: 'StockApproval', label: 'Request Approval', icon: 'checkmark-done-outline', module: 'stock-approval', group: 'stock' });
    items.push({ key: 'Users', label: 'Users', icon: 'people-outline', module: 'users', group: 'admin' });
    items.push({ key: 'Audit', label: 'Audit Log', icon: 'document-text-outline', module: 'audit', group: 'admin' });
  }

  const filtered = useMemo(() => items.filter((it) =>
    (filter === 'all' || it.group === filter) &&
    (!search.trim() || it.label.toLowerCase().includes(search.trim().toLowerCase()))
  ), [items.length, search, filter, user?.role]);

  return (
    <Screen>
      <PageHeader title="Menu" subtitle={myBranch?.name || 'Business management'} />
      {subscriptionWarning ? (
        <Pressable onPress={() => nav.navigate('Subscription')}>
          <View style={{ backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warning, borderRadius: 12, padding: 11, marginBottom: 12, flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="alert-circle" size={18} color={colors.warning} style={{ marginRight: 8 }} />
            <Text style={{ flex: 1, color: colors.warning, fontSize: 12, fontWeight: '700' }}>{subscriptionWarning} Tap to pay.</Text>
          </View>
        </Pressable>
      ) : null}
      <SearchBar value={search} onChange={setSearch} placeholder="Search menu..." />
      <FilterChips items={[
        { id: 'all' as const, label: 'All' },
        { id: 'sales' as const, label: 'Sales' },
        { id: 'catalog' as const, label: 'Catalog' },
        { id: 'stock' as const, label: 'Stock' },
        { id: 'finance' as const, label: 'Finance' },
        { id: 'admin' as const, label: 'Admin' },
      ]} value={filter} onChange={setFilter} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {filtered.map((it) => {
          const ok = hasPerm(it.module);
          return (
            <Pressable key={it.key} onPress={() => ok ? nav.navigate(it.key as any, {} as never) : nav.navigate('Notifications' as any)}
              style={{ width: '48%', backgroundColor: colors.card, borderRadius: 14, padding: 15, marginBottom: 10, borderWidth: 1, borderColor: colors.border, opacity: ok ? 1 : 0.55 }}>
              <Row>
                <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={it.icon} size={20} color={ok ? colors.primary : colors.muted} />
                </View>
                {it.badge && Number(it.badge) > 0 ? (
                  <View style={{ marginLeft: 6, backgroundColor: colors.danger, borderRadius: 10, minWidth: 18, paddingHorizontal: 5, alignItems: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{it.badge}</Text>
                  </View>
                ) : null}
              </Row>
              <Text style={{ color: ok ? colors.text : colors.sub, fontWeight: '700', marginTop: 10, fontSize: 14 }}>{it.label}</Text>
              {!ok ? <Text style={{ color: colors.danger, fontSize: 11, marginTop: 2 }}>Admin only</Text> : null}
            </Pressable>
          );
        })}
      </View>

      <Card>
        <Text style={{ color: colors.sub, fontSize: 13 }}>
          Logged in as <Text style={{ fontWeight: '700', color: colors.text }}>{user?.firstName} {user?.lastName}</Text> ({user?.username})
        </Text>
        <Pressable onPress={logout} style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, backgroundColor: colors.dangerSoft, borderRadius: 10 }}>
          <Ionicons name="log-out-outline" size={18} color={colors.danger} style={{ marginRight: 8 }} />
          <Text style={{ color: colors.danger, fontWeight: '700' }}>Sign out</Text>
        </Pressable>
      </Card>
    </Screen>
  );
}
