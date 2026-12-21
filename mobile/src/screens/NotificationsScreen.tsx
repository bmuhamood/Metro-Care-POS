import React from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, SectionTitle, Badge, Empty, Button } from '../ui';
import { formatDateTime } from '../lib/format';

export default function NotificationsScreen() {
  const { data, markAllNotificationsRead } = useApp();
  const list = [...data.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <Screen>
      <SectionTitle title={`Notifications (${list.filter((n) => !n.isRead).length} unread)`} action={
        list.length ? <Button label="Mark all read" variant="outline" icon="checkmark-done" onPress={() => markAllNotificationsRead()} /> : null
      } />
      {list.length === 0 ? <Empty text="No notifications yet" icon="notifications-outline" /> : null}
      {list.map((n) => (
        <Card key={n.id} style={[n.isRead ? {} : {}, { padding: 12, backgroundColor: n.isRead ? colors.card : colors.primarySoft }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Badge label={n.type} color={colors.primary} soft />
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