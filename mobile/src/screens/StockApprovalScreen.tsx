import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, Badge, Empty, SearchBar, FilterChips, PageHeader, Picker, Divider } from '../ui';
import { formatCurrency, formatDateTime } from '../lib/format';

type Filter = 'all' | 'pending' | 'approved' | 'rejected';

import { useT } from '../lib/i18n';
export default function StockApprovalScreen() {
  
  const t = useT();const { data, approveStockRequest, rejectStockRequest, getBranch, catchErr } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState<{ id: string } | null>(null);
  const [approved, setApproved] = useState<Record<string, string>>({});
  const [rejectInfo, setRejectInfo] = useState<{ id: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [branchId, setBranchId] = useState('all');

  const requests = useMemo(() => data.stockRequests
    .filter((r) => filter === 'all' || r.status === filter)
    .filter((r) => branchId === 'all' || r.branchId === branchId)
    .filter((r) => {
      const q = search.trim().toLowerCase();
      return !q || `${r.requestNumber} ${getBranch(r.branchId)?.name || ''} ${r.items.map((i) => data.products.find((p) => p.id === i.productId)?.name || '').join(' ')}`.toLowerCase().includes(q);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [data.stockRequests, data.products, search, filter, branchId, getBranch]);

  const doApprove = async () => {
    if (!open) return;
    const map: Record<string, number> = {};
    for (const it of data.stockRequests.find((r) => r.id === open.id)?.items || []) {
      map[it.productId] = Number(approved[it.productId]) || it.requestedQuantity;
    }
    setBusy(true);
    try {
      await approveStockRequest(open.id, map);
      setOpen(null); setApproved({});
    } catch (e) {
      catchErr(e, 'Approval failed');
    } finally {
      setBusy(false);
    }
  };

  const doReject = async () => {
    if (!rejectInfo) return;
    setBusy(true);
    try {
      await rejectStockRequest(rejectInfo.id, rejectInfo.reason || 'Not approved');
      setRejectInfo(null);
    } catch (e) {
      catchErr(e, 'Reject failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader title="Request Approval" subtitle={`${requests.length} stock requests`} />
      <SearchBar value={search} onChange={setSearch} placeholder="Search request, branch or product..." />
      <FilterChips items={[
        { id: 'all' as const, label: t('all') }, { id: 'pending' as const, label: 'Pending' },
        { id: 'approved' as const, label: 'Approved' }, { id: 'rejected' as const, label: 'Rejected' },
      ]} value={filter} onChange={setFilter} />
      <Picker label="Branch" value={branchId} options={[{ label: 'All branches', value: 'all' }, ...data.branches.map((b) => ({ label: b.name, value: b.id }))]} onChange={setBranchId} />

      {requests.length === 0 ? <Empty text="No stock requests match your search" icon="checkmark-done" /> : null}
      {requests.map((r) => (
        <Card key={r.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.text }}>{r.requestNumber}</Text>
            <Badge label={r.status} color={r.status === 'pending' ? colors.warning : r.status === 'approved' ? colors.primary : colors.danger} />
          </Row>
          <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>
            {getBranch(r.branchId)?.name || '-'} · {formatDateTime(r.createdAt)}
          </Text>
          {r.items.map((it) => {
            const p = data.products.find((x) => x.id === it.productId);
            return (
              <Text key={it.productId} style={{ color: colors.text, marginTop: 4, fontSize: 13 }}>
                • {p?.name || it.productId} × {it.requestedQuantity} · {formatCurrency(it.unitCost, s)}
              </Text>
            );
          })}
          {r.status === 'pending' ? (
            <Row style={{ marginTop: 10 }}>
              <View style={{ flex: 1, marginRight: 6 }}>
                <Button label="Approve" icon="checkmark" onPress={() => setOpen({ id: r.id })} />
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <Button label="Reject" variant="danger" icon="close" onPress={() => setRejectInfo({ id: r.id, reason: '' })} />
              </View>
            </Row>
          ) : null}
        </Card>
      ))}

      <Sheet visible={!!open} title="Approve quantities" onClose={() => { setOpen(null); setApproved({}); }}>
        {open ? (
          <>
            <Text style={{ color: colors.sub, marginBottom: 12 }}>Quantities are pre-filled with the requested amounts. Adjust if needed.</Text>
            {data.stockRequests.find((r) => r.id === open.id)?.items.map((it) => {
              const p = data.products.find((x) => x.id === it.productId);
              return (
                <Input key={it.productId} label={p?.name || it.productId}
                  keyboardType="numeric" defaultValue={String(it.requestedQuantity)}
                  onChangeText={(t) => setApproved((prev) => ({ ...prev, [it.productId]: t }))} />
              );
            })}
            <Button label="Approve request" onPress={doApprove} loading={busy} icon="checkmark-circle" />
          </>
        ) : null}
      </Sheet>

      <Sheet visible={!!rejectInfo} title="Reject request" onClose={() => setRejectInfo(null)}>
        {rejectInfo ? (
          <>
            <Input label="Reason" value={rejectInfo.reason} onChangeText={(t) => setRejectInfo({ ...rejectInfo, reason: t })} />
            <Button label="Reject request" variant="danger" onPress={doReject} loading={busy} icon="close" />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
