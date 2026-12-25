import React from 'react';
import { Text } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, PageHeader, InfoBanner, Card, Row } from '../ui';
import SubscriptionPaymentForm from '../components/SubscriptionPaymentForm';

import { useT } from '../lib/i18n';
export default function SubscriptionScreen() {
  
  const t = useT();const { subscription, subscriptionWarning, subscriptionBlocked } = useApp();
  const endDate = subscription?.periodEnd || subscription?.trialEndsAt;
  return (
    <Screen>
      <PageHeader title={t('subscription')} subtitle="Plan, payment status and renewal" />
      {subscriptionBlocked ? (
        <InfoBanner text="Your subscription has expired and the 7-day payment allowance has ended. Pay below to unlock the app." tone="danger" />
      ) : null}
      {subscriptionWarning ? <InfoBanner text={subscriptionWarning} tone="warning" /> : null}
      {subscription ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.primary }}>{subscription.planName || 'Plan'}</Text>
            <Text style={{ color: subscription.writable === false ? colors.danger : '#0f766e', fontWeight: '800', fontSize: 12, textTransform: 'uppercase' }}>
              {subscription.status || 'active'}
            </Text>
          </Row>
          <Text style={{ color: colors.sub, fontSize: 13, marginTop: 6 }}>
            Price: UGX {Number(subscription.price || 0).toLocaleString()} / month
          </Text>
          <Text style={{ color: colors.sub, fontSize: 13, marginTop: 2 }}>
            Period end / next renewal: {endDate ? new Date(endDate).toLocaleDateString('en-GB') : '-'}
          </Text>
          <Text style={{ color: colors.sub, fontSize: 13, marginTop: 2 }}>
            7-day payment allowance ends: {subscription.graceEndsAt ? new Date(subscription.graceEndsAt).toLocaleDateString('en-GB') : '-'}
          </Text>
          {subscription.usage ? (
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 8 }}>
              Usage: {subscription.usage.branches || 0} branches • {subscription.usage.users || 0} users • {subscription.usage.products || 0} products
            </Text>
          ) : null}
        </Card>
      ) : null}
      <SubscriptionPaymentForm />
    </Screen>
  );
}
