import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, SectionTitle, Badge, Empty, Divider } from '../ui';
import { formatCurrency, formatDateTime } from '../lib/format';

export default function StockApprovalScreen() {
  const { data, approveStockRequest, rejectStockRequest, getBranch, catchErr } = useApp();
  const s = data.settings;
  const [open, setOpen] = useState<{ id: string } | null>(null);
  const [approved, setApproved] = useState<Record<string, string>>({});
  const [rejectInfo, setRejectInfo] = useState<{ id: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const pending = data.stockRequests
    .filter((r) => r.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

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
      {pending.length === 0 ? <Empty text="No pending requests" icon="checkmark-done" /> : null}
      {pending.map((r) => (
        <Card key={r.id} style={{ padding: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.text }}>{r.requestNumber}</Text>
            <Badge label={r.status} color={colors.warning} />
          </Row>
          <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>{getBranch(r.branchId)?.name || '—'} · {formatDateTime(r.createdAt)}</Text>
          {r.items.map((it) => {
            const p = data.products.find((x) => x.id === it.productId);
            return (
              <Text key={it.productId} style={{ color: colors.text, marginTop: 4, fontSize: 13 }}>
                • {p?.name || it.productId} — {it.requestedQuantity} × {formatCurrency(it.unitCost, s)}
              </Text>
            );
          })}
          <Row style={{ marginTop: 10 }}>
            <View style={{ flex: 1, marginRight: 6 }}>
              <Button label="Approve" icon="checkmark" onPress={() => setOpen({ id: r.id })} />
            </View>
            <View style={{ flex: 1, marginLeft: 6 }}>
              <Button label="Reject" variant="danger" icon="close" onPress={() => setRejectInfo({ id: r.id, reason: '' })} />
            </View>
          </Row>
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