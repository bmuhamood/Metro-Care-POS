import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, SectionTitle, Button, Badge, Empty } from '../ui';
import { formatCurrency, formatDate } from '../lib/format';

export default function ReportsScreen() {
  const { data, myBranch, catchErr } = useApp();
  const s = data.settings;
  const [tab, setTab] = useState<'summary' | 'sales' | 'expenses' | 'credits'>('summary');

  const all = data.sales;
  const branch = myBranch?.id;
  const CREDIT_OPEN = { status: ['pending', 'partial', 'outstanding'] };
  const sales = all.filter((x) => branch ? x.branchId === branch : true);
  const expenses = data.expenses.filter((x) => branch ? x.branchId === branch : true);
  const credits = data.creditSales.filter((x) => (branch ? x.branchId === branch : true) && CREDIT_OPEN.status.includes(x.status));

  const now = new Date();
  const monthKey = (d: string) => { const dt = new Date(d); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; };
  const monthKeyNow = monthKey(now.toISOString());
  const monthSales = sales.filter((x) => monthKey(x.createdAt) === monthKeyNow);
  const monthExpenses = expenses.filter((x) => monthKey(x.date) === monthKeyNow);
  const todaySales = sales.filter((x) => new Date(x.createdAt).toDateString() === now.toDateString());

  const revenue = sales.reduce((a, x) => a + (x.paymentMethod === 'credit' ? x.amountPaid : x.totalAmount), 0);
  const monthRevenue = monthSales.reduce((a, x) => a + (x.paymentMethod === 'credit' ? x.amountPaid : x.totalAmount), 0);
  const todayRevenue = todaySales.reduce((a, x) => a + (x.paymentMethod === 'credit' ? x.amountPaid : x.totalAmount), 0);
  const cost = sales.reduce((a, x) => a + x.items.reduce((b, i) => b + (data.products.find((p) => p.id === i.productId)?.buyingPrice || 0) * i.quantity, 0), 0);
  const monthCost = monthSales.reduce((a, x) => a + x.items.reduce((b, i) => b + (data.products.find((p) => p.id === i.productId)?.buyingPrice || 0) * i.quantity, 0), 0);
  const profit = revenue - cost - expenses.reduce((a, e) => a + e.amount, 0);
  const monthProfit = monthRevenue - monthCost - monthExpenses.reduce((a, e) => a + e.amount, 0);
  const expenseTotal = expenses.reduce((a, e) => a + e.amount, 0);
  const creditOut = credits.reduce((a, c) => a + c.balance, 0);
  const collected = data.creditSales.filter((x) => branch ? x.branchId === branch : true).reduce((a, c) => a + (c.status === 'paid' ? c.balance + c.amountPaid : c.amountPaid), 0);
  const cap = (data.capitals.find((c) => c.branchId === myBranch?.id)?.totalCapital || 0);

  const share = async () => {
    const lines = [
      `${s.businessName} — Sales report (${myBranch?.name || 'All branches'})`,
      `Generated: ${new Date().toLocaleString('en-GB')}`,
      '',
      `Today's revenue: ${formatCurrency(todayRevenue, s)}`,
      `This month's revenue: ${formatCurrency(monthRevenue, s)}`,
      `Total revenue: ${formatCurrency(revenue, s)}`,
      `Total expenses: ${formatCurrency(expenseTotal, s)}`,
      `This month's profit: ${formatCurrency(monthProfit, s)}`,
      `Estimated profit: ${formatCurrency(profit, s)}`,
      `Outstanding credit: ${formatCurrency(creditOut, s)}`,
      `Capital: ${formatCurrency(cap, s)}`,
    ];
    try { await Share.share({ message: lines.join('\n'), title: 'Sales report' }); }
    catch (e) { catchErr(e, 'Share failed'); }
  };

  const Stat = ({ label, value, color = colors.primary }: { label: string; value: string; color?: string }) => (
    <Card style={{ flex: 1, marginRight: 8 }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color }}>{value}</Text>
      <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>{label}</Text>
    </Card>
  );

  return (
    <Screen>
      <Row style={{ marginBottom: 12 }}>
        {(['summary', 'sales', 'expenses', 'credits'] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)}
            style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 10, marginHorizontal: 2, backgroundColor: tab === t ? colors.primary : colors.card, borderWidth: 1, borderColor: tab === t ? colors.primary : colors.border }}>
            <Text style={{ color: tab === t ? '#fff' : colors.text, fontWeight: '700', textTransform: 'capitalize', fontSize: 12 }}>{t}</Text>
          </Pressable>
        ))}
      </Row>

      {tab === 'summary' ? (
        <>
          <Button label="Share report" icon="share-outline" onPress={share} />
          <Row>
            <Stat label="Today" value={formatCurrency(todayRevenue, s)} />
            <Stat label="This month" value={formatCurrency(monthRevenue, s)} color={colors.info} />
          </Row>
          <Row>
            <Stat label="Total revenue" value={formatCurrency(revenue, s)} color={colors.primaryDark} />
            <Stat label="Expenses" value={formatCurrency(expenseTotal, s)} color={colors.danger} />
          </Row>
          <Row>
            <Stat label="Profit (est.)" value={formatCurrency(profit, s)} color={colors.warning} />
            <Stat label="Outstanding credit" value={formatCurrency(creditOut, s)} color={colors.danger} />
          </Row>
          <Row>
            <Stat label="Credit collected" value={formatCurrency(collected, s)} color={colors.info} />
            <Stat label="Capital" value={formatCurrency(cap, s)} color={colors.primary} />
          </Row>
        </>
      ) : null}

      {tab === 'sales' ? (
        <>
          <SectionTitle title={`Sales (${sales.length})`} />
          {sales.length === 0 ? <Empty text="No sales to report" icon="receipt-outline" /> : null}
          {sales.slice(0, 40).map((x) => (
            <Card key={x.id} style={{ padding: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{x.invoiceNumber}</Text>
                <Badge label={x.paymentMethod} color={colors.primary} soft />
              </Row>
              <Text style={{ color: colors.sub, fontSize: 12 }}>{formatDate(x.createdAt)} · {formatCurrency(x.totalAmount, s)}</Text>
            </Card>
          ))}
        </>
      ) : null}

      {tab === 'expenses' ? (
        <>
          <SectionTitle title={`Expenses (${expenses.length})`} />
          {expenses.length === 0 ? <Empty text="No expenses to report" icon="wallet-outline" /> : null}
          {expenses.slice(0, 40).map((x) => (
            <Card key={x.id} style={{ padding: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{x.category}</Text>
                <Text style={{ fontWeight: '700', color: colors.danger }}>{formatCurrency(x.amount, s)}</Text>
              </Row>
              <Text style={{ color: colors.sub, fontSize: 12 }}>{x.description || x.category} · {formatDate(x.date)}</Text>
            </Card>
          ))}
        </>
      ) : null}

      {tab === 'credits' ? (
        <>
          <SectionTitle title={`Credits (${credits.length})`} />
          {credits.length === 0 ? <Empty text="No credit transactions" icon="card-outline" /> : null}
          {credits.map((x) => (
            <Card key={x.id} style={{ padding: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{x.status}</Text>
                <Text style={{ fontWeight: '700', color: CREDIT_OPEN.status.includes(x.status) ? colors.danger : colors.primary }}>{formatCurrency(x.balance, s)}</Text>
              </Row>
              <Text style={{ color: colors.sub, fontSize: 12 }}>Paid {formatCurrency(x.amountPaid, s)} of {formatCurrency(x.totalAmount, s)}</Text>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}