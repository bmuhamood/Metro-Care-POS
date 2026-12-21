import React from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Badge, Empty, Row } from '../ui';
import { formatDateTime } from '../lib/format';

export default function AuditScreen() {
  const { data, getBranch, getUser } = useApp();
  const list = [...data.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);

  return (
    <Screen>
      {list.length === 0 ? <Empty text="No audit records yet" icon="document-text-outline" /> : null}
      {list.map((l) => {
        const by = getUser(l.userId);
        return (
          <Card key={l.id} style={{ padding: 10 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Badge label={l.module} color={colors.primary} soft />
              <Badge label={l.action} color={l.action.includes('delete') ? colors.danger : colors.info} />
            </Row>
            <Text style={{ color: colors.text, marginTop: 6, fontSize: 13 }}>{l.description}</Text>
            <Text style={{ color: colors.sub, fontSize: 11, marginTop: 4 }}>
              {by ? `${by.firstName} ${by.lastName} (${by.username})` : l.userId} · {getBranch(l.branchId)?.name || '—'} · {formatDateTime(l.createdAt)}
            </Text>
          </Card>
        );
      })}
    </Screen>
  );
}