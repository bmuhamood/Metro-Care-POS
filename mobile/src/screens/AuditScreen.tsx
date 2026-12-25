import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Badge, Empty, Row, SearchBar, FilterChips, PageHeader } from '../ui';
import { formatDateTime } from '../lib/format';

import { useT } from '../lib/i18n';
export default function AuditScreen() {
  
  const t = useT();const { data, getBranch, getUser } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'create' | 'update' | 'delete' | 'sale' | 'return'>('all');

  const list = useMemo(() => [...data.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter((l) => {
    const by = getUser(l.userId);
    const q = search.trim().toLowerCase();
    const hay = [l.description, l.module, l.action, by ? `${by.firstName} ${by.lastName} ${by.username}` : l.userId].join(' ').toLowerCase();
    const mq = !q || hay.includes(q);
    const mf = filter === 'all' || l.action.toLowerCase().includes(filter) || l.module.toLowerCase().includes(filter);
    return mq && mf;
  }).slice(0, 150), [data.auditLogs, search, filter, getUser]);

  return (
    <Screen>
      <PageHeader title={t('audit_log')} subtitle={`${list.length} recent events`} />
      <SearchBar value={search} onChange={setSearch} placeholder="Search action, user or description..." />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'create' as const, label: 'Creates' },
        { id: 'update' as const, label: 'Updates' }, { id: 'delete' as const, label: 'Deletes' },
        { id: 'sale' as const, label: 'Sales' }, { id: 'return' as const, label: 'Returns' },
      ]} value={filter} onChange={setFilter} />
      {list.length === 0 ? <Empty text="No audit records match your search" icon="document-text-outline" /> : null}
      {list.map((l) => {
        const by = getUser(l.userId);
        return (
          <Card key={l.id} style={{ padding: 10 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Badge label={l.module} color={colors.primary} soft />
              <Badge label={l.action} color={/delete|return/i.test(l.action) ? colors.danger : colors.info} />
            </Row>
            <Text style={{ color: colors.text, marginTop: 6, fontSize: 13 }}>{l.description}</Text>
            <Text style={{ color: colors.sub, fontSize: 11, marginTop: 4 }}>
              {by ? `${by.firstName} ${by.lastName} (${by.username})` : l.userId} · {getBranch(l.branchId)?.name || '-'} · {formatDateTime(l.createdAt)}
            </Text>
          </Card>
        );
      })}
    </Screen>
  );
}
