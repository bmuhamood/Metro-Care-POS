import React, { useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, SectionTitle, Badge, Empty, Button, SearchBar, FilterChips, PageHeader } from '../ui';
import { formatDateTime } from '../lib/format';

import { useT } from '../lib/i18n';
export default function NotificationsScreen() {
  
  const t = useT();const { data, markAllNotificationsRead, subscriptionWarning } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'subscription' | 'low_stock' | 'credit' | 'sales'>('all');

  const list = useMemo(() => [...data.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter((n) => {
    const q = search.trim().toLowerCase();
    const mq = !q || [n.title, n.message, n.type].some((v) => String(v || '').toLowerCase().includes(q));
    const mf = filter === 'all' ? true : filter === 'unread' ? !n.isRead : n.type === filter;
    return mq && mf;
  }), [data.notifications, search, filter]);

  return (
    <Screen>
      <PageHeader title={t('notifications')} subtitle={`${data.notifications.filter((n) => !n.isRead).length} unread`} right={
        list.length ? <Button label="Mark all read" variant="outline" icon="checkmark-done" onPress={() => markAllNotificationsRead()} /> : undefined
      } />
      {subscriptionWarning ? (
        <View style={{ backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warning, borderRadius: 12, padding: 11, marginBottom: 12, flexDirection: 'row', alignItems: 'flex-start' }}>
          <Ionicons name="alert-circle" size={17} color={colors.warning} style={{ marginRight: 8, marginTop: 1 }} />
          <Text style={{ flex: 1, color: colors.warning, fontSize: 12, fontWeight: '700' }}>{subscriptionWarning}</Text>
        </View>
      ) : null}
      <SearchBar value={search} onChange={setSearch} placeholder="Search notifications..." />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'unread' as const, label: 'Unread' },
        { id: 'subscription' as const, label: 'Subscription' }, { id: 'low_stock' as const, label: 'Stock' },
        { id: 'credit' as const, label: 'Credit' }, { id: 'sales' as const, label: 'Sales' },
      ]} value={filter} onChange={setFilter} />
      <SectionTitle title={`Results (${list.length})`} />
      {list.length === 0 ? <Empty text="No notifications match your filters" icon="notifications-outline" /> : null}
      {list.map((n) => (
        <Card key={n.id} style={{ padding: 12, backgroundColor: n.isRead ? colors.card : colors.primarySoft }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Badge label={n.type} color={n.type === 'subscription' ? colors.warning : colors.primary} soft />
            {!n.isRead ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} /> : null}
          </View>
          <Text style={{ fontWeight: '700', color: colors.text, marginTop: 8 }}>{n.title}</Text>
          {n.message ? <Text style={{ color: colors.sub, fontSize: 13, marginTop: 2 }}>{n.message}</Text> : null}
          <Text style={{ color: colors.muted, fontSize: 11, marginTop: 6 }}>{formatDateTime(n.createdAt)}</Text>
        </Card>
      ))}
    </Screen>
  );
}
