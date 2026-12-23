import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Button, Card, FilterChips, InfoBanner, Input, Picker, Row, SearchBar, SectionTitle, Empty } from '../ui';

const METHODS = [
  { id: 'mtn_momo', label: 'MTN MoMo' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'bank_transfer', label: 'Bank transfer' },
  { id: 'cash', label: 'Cash' },
  { id: 'other', label: 'Other' },
];

export default function SubscriptionPaymentForm({ compact = false }: { compact?: boolean }) {
  const { subscription, submitPayment, catchErr, notify, hasPerm } = useApp();
  const canPay = hasPerm('settings');
  const plans = Array.isArray(subscription?.plans) ? subscription.plans : [];
  const [planId, setPlanId] = useState(String(subscription?.planId || plans[0]?.id || ''));
  const [months, setMonths] = useState('1');
  const [method, setMethod] = useState('mtn_momo');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [paySearch, setPaySearch] = useState('');
  const [payFilter, setPayFilter] = useState<'all' | 'pending' | 'verified'>('all');

  const selected = plans.find((p: any) => p.id === (planId || subscription?.planId));
  const expected = Number(selected?.price_ugx || subscription?.price || 0) * Number(months || 1);

  const pay = async () => {
    if (!reference.trim()) { notify('Enter the transaction ID / payment reference.'); return; }
    setBusy(true);
    setMsg('');
    try {
      await submitPayment({
        planId: planId || subscription?.planId || '',
        months: Number(months) || 1,
        method,
        reference: reference.trim(),
        amount: amount ? Number(amount) : undefined,
      });
      setMsg('Payment submitted. Our team will confirm it shortly; the app unlocks once verified.');
      setReference('');
      setAmount('');
    } catch (e) {
      catchErr(e, 'Could not submit payment');
    } finally {
      setBusy(false);
    }
  };

  const payments = useMemo(() => (Array.isArray(subscription?.payments) ? subscription.payments : []).filter((p: any) => {
    const q = paySearch.trim().toLowerCase();
    const mq = !q || `${p.reference || ''} ${p.method || ''} ${p.amount || ''} ${p.status || ''}`.toLowerCase().includes(q);
    const mf = payFilter === 'all' || (payFilter === 'verified' ? p.status === 'verified' : p.status !== 'verified');
    return mq && mf;
  }), [subscription?.payments, paySearch, payFilter]);

  if (!canPay) {
    return (
      <InfoBanner
        tone="warning"
        text="Only the business owner can submit subscription payments. Please ask the owner to pay and unlock the app."
      />
    );
  }

  return (
    <View>
      {!compact ? (
        <Card>
          <Text style={{ fontSize: 13, color: colors.sub }}>Current plan</Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.primary, marginTop: 2 }}>
            {subscription?.planName || 'Subscription'}
          </Text>
          <Text style={{ color: colors.sub, marginTop: 4 }}>
            Status: {subscription?.status || 'unknown'} | Paid until:{' '}
            {subscription?.periodEnd ? new Date(subscription.periodEnd).toLocaleDateString('en-GB') : '-'}
          </Text>
          {subscription?.graceEndsAt ? (
            <Text style={{ color: colors.warning, fontSize: 12, marginTop: 4 }}>
              7-day payment allowance ends {new Date(subscription.graceEndsAt).toLocaleDateString('en-GB')}
            </Text>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <SectionTitle title={compact ? 'Pay or renew' : 'Submit payment'} />
        {typeof subscription?.instructions === 'string' && subscription.instructions ? (
          <InfoBanner text={subscription.instructions} tone="info" />
        ) : null}
        {plans.length > 0 ? (
          <Picker
            label="Plan"
            value={planId}
            options={plans.map((p: any) => ({ label: `${p.name} - UGX ${Number(p.price_ugx || 0).toLocaleString()}/month`, value: p.id }))}
            onChange={setPlanId}
          />
        ) : null}
        <Picker
          label="Months"
          value={months}
          options={[1, 2, 3, 6, 12].map((m) => ({ label: String(m), value: String(m) }))}
          onChange={setMonths}
        />
        <Picker label="Paid with" value={method} options={METHODS.map((m) => ({ label: m.label, value: m.id }))} onChange={setMethod} />
        <Input
          label="Transaction ID / reference *"
          value={reference}
          onChangeText={setReference}
          placeholder="e.g. MP240101.1234.A12345"
        />
        <Input
          label="Amount paid (UGX)"
          value={amount}
          onChangeText={setAmount}
          keyboardType="numeric"
          placeholder={String(expected)}
        />
        <Text style={{ color: colors.sub, fontSize: 13, marginBottom: 8 }}>
          Amount due: <Text style={{ fontWeight: '800', color: colors.text }}>UGX {expected.toLocaleString()}</Text>
        </Text>
        {msg ? <InfoBanner text={msg} tone="success" /> : null}
        <Button label="I have paid - submit" icon="card-outline" onPress={pay} loading={busy} />
        {subscription?.support ? (
          <Text style={{ color: colors.muted, fontSize: 11, marginTop: 8 }}>Need help? {String(subscription.support)}</Text>
        ) : null}
      </Card>

      {!compact && Array.isArray(subscription?.payments) && subscription.payments.length > 0 ? (
        <Card>
          <SectionTitle title={`Payment history (${payments.length})`} />
          <SearchBar value={paySearch} onChange={setPaySearch} placeholder="Search reference, method or amount..." />
          <FilterChips items={[
            { id: 'all' as const, label: 'All' }, { id: 'pending' as const, label: 'Pending' },
            { id: 'verified' as const, label: 'Confirmed' },
          ]} value={payFilter} onChange={setPayFilter} />
          {payments.length === 0 ? <Empty text="No payments match your search" icon="receipt-outline" /> : null}
          {payments.slice(0, 15).map((p: any) => (
            <Row key={p.id} style={{ justifyContent: 'space-between', marginVertical: 6 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>
                  UGX {Number(p.amount || 0).toLocaleString()} - {p.reference}
                </Text>
                <Text style={{ color: colors.sub, fontSize: 11 }}>
                  {p.createdAt ? new Date(p.createdAt).toLocaleDateString('en-GB') : ''}
                </Text>
              </View>
              <Text style={{ color: p.status === 'verified' ? '#0f766e' : colors.warning, fontWeight: '700', fontSize: 12 }}>
                {p.status === 'verified' ? 'Confirmed' : p.status === 'rejected' ? 'Rejected' : 'Pending'}
              </Text>
            </Row>
          ))}
        </Card>
      ) : null}
    </View>
  );
}
