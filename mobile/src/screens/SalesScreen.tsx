import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Screen, Card, Row, Badge, Empty } from '../ui';
import { formatCurrency, isToday } from '../lib/format';

export default function SalesScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, getBranch, getProduct } = useApp();
  const s = data.settings;
  const [filter, setFilter] = useState<'all' | 'today' | 'credit'>('all');

  const list = data.sales
    .filter((sl) => filter === 'all' ? true : filter === 'today' ? isToday(sl.createdAt) : sl.paymentMethod === 'credit')
    .slice(0, 60);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>Sales</Text>
      </View>
      <Row style={{ marginBottom: 12 }}>
        {(['all', 'today', 'credit'] as const).map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)}
            style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, marginRight: 8, backgroundColor: filter === f ? colors.primary : colors.card, borderWidth: 1, borderColor: filter === f ? colors.primary : colors.border }}>
            <Text style={{ color: filter === f ? '#fff' : colors.text, fontWeight: '700', textTransform: 'capitalize' }}>{f}</Text>
          </Pressable>
        ))}
      </Row>
      {list.length === 0 ? <Empty text="No sales match this filter" icon="receipt-outline" /> : null}
        {list.map((sl) => (
          <Card key={sl.id} style={{ padding: 12 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: colors.text }}>{sl.invoiceNumber}</Text>
              <Badge label={sl.paymentMethod.toUpperCase()} color={sl.paymentMethod === 'credit' ? colors.danger : colors.primary} soft />
            </Row>
            <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>{getBranch(sl.branchId)?.name || '—'} · {new Date(sl.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
            <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
              <Text style={{ color: colors.sub, fontSize: 12 }}>
                {sl.items.reduce((a, i) => a + i.quantity, 0)} item(s)
              </Text>
              <Text style={{ fontWeight: '800', color: colors.primary, fontSize: 15 }}>{formatCurrency(sl.totalAmount, s)}</Text>
            </Row>
            <Pressable onPress={() => nav.navigate('Receipt', { id: sl.id })} style={{ marginTop: 8, alignItems: 'center', paddingVertical: 8, backgroundColor: colors.primarySoft, borderRadius: 8 }}>
              <Text style={{ color: colors.primaryDark, fontWeight: '700' }}>View receipt</Text>
            </Pressable>
          </Card>
        ))}
    </Screen>
  );
}