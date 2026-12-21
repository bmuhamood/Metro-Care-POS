import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Screen, Card, Row, Badge } from '../ui';

type Dest = { key: keyof RootStackParamList; label: string; icon: keyof typeof Ionicons.glyphMap; module: string; badge?: string };

export default function MenuScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { hasPerm, data, user, logout, myBranch } = useApp();

  const items: Dest[] = [
    { key: 'Products', label: 'Products', icon: 'cube-outline', module: 'products' },
    { key: 'Categories', label: 'Categories', icon: 'pricetags-outline', module: 'products' },
    { key: 'Suppliers', label: 'Suppliers', icon: 'card-outline', module: 'suppliers' },
    { key: 'Customers', label: 'Customers', icon: 'people-outline', module: 'customers' },
    { key: 'Stocks', label: 'Stock & Adjustments', icon: 'archive-outline', module: 'stock' },
    { key: 'StockRequests', label: 'Stock Requests', icon: 'cart-outline', module: 'stock' },
    { key: 'Transfers', label: 'Transfers', icon: 'swap-horizontal-outline', module: 'transfers' },
    { key: 'Expenses', label: 'Expenses', icon: 'wallet-outline', module: 'expenses' },
    { key: 'Credits', label: 'Credits', icon: 'card-outline', module: 'credits' },
    { key: 'Capital', label: 'Capital', icon: 'trending-up-outline', module: 'capital' },
    { key: 'Reports', label: 'Reports', icon: 'bar-chart-outline', module: 'reports' },
    { key: 'Notifications', label: 'Notifications', icon: 'notifications-outline', module: 'notifications', badge: String(data.notifications.filter((n) => !n.isRead).length || '') },
    { key: 'Settings', label: 'Settings', icon: 'settings-outline', module: 'settings' },
  ];
  if (user?.role === 'admin') {
    items.splice(8, 0, { key: 'StockApproval', label: 'Request Approval', icon: 'checkmark-done-outline', module: 'stock-approval' });
    items.push({ key: 'Users', label: 'Users', icon: 'people-outline', module: 'users' });
    items.push({ key: 'Audit', label: 'Audit Log', icon: 'document-text-outline', module: 'audit' });
  }

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>Menu</Text>
        <Badge label={myBranch?.name || '—'} color={colors.primary} soft />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {items.map((it) => {
          const ok = hasPerm(it.module);
          return (
            <Pressable key={it.key} onPress={() => ok ? nav.navigate(it.key as any, {} as never) : nav.navigate('Notifications' as any)}
              style={{ width: '48%', backgroundColor: ok ? colors.card : colors.bg, borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: colors.border, opacity: ok ? 1 : 0.5 }}>
              <Row>
                <Ionicons name={it.icon} size={22} color={ok ? colors.primary : colors.muted} />
                {it.badge && Number(it.badge) > 0 ? (
                  <View style={{ marginLeft: 6, backgroundColor: colors.danger, borderRadius: 10, minWidth: 18, paddingHorizontal: 5, alignItems: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{it.badge}</Text>
                  </View>
                ) : null}
              </Row>
              <Text style={{ color: ok ? colors.text : colors.sub, fontWeight: '700', marginTop: 10 }}>{it.label}</Text>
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