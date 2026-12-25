import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, Share } from 'react-native';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, SectionTitle, Button, Badge, Empty, SearchBar, FilterChips, PageHeader } from '../ui';
import { formatCurrency, formatDate } from '../lib/format';
import { summarizeNegotiated } from '../lib/negotiated';

type Tab = 'summary' | 'sales' | 'expenses' | 'credits';
type Period = 'all' | 'today' | 'week' | 'month';

import { useT } from '../lib/i18n';
export default function ReportsScreen() {
  
  const t = useT();const { data, myBranch, catchErr } = useApp();
  const s = data.settings;
  const [tab, setTab] = useState<Tab>('summary');
  const [period, setPeriod] = useState<Period>('all');
  const [search, setSearch] = useState('');

  const branch = myBranch?.id;
  const inPeriod = (d: string) => {
    const days = (Date.now() - new Date(d).getTime()) / 86400000;
    return period === 'all' ? true : period === 'today' ? days < 1 : period === 'week' ? days <= 7 : days <= 31;
  };
  const sales = useMemo(() => data.sales.filter((x) => (branch ? x.branchId === branch : true) && inPeriod(x.createdAt)), [data.sales, branch, period]);
  const expenses = useMemo(() => data.expenses.filter((x) => (branch ? x.branchId === branch : true) && inPeriod(x.date)), [data.expenses, branch, period]);
  const credits = useMemo(() => data.creditSales.filter((x) => (branch ? x.branchId === branch : true) && inPeriod(x.createdAt) && ['pending', 'partial', 'outstanding'].includes(x.status)), [data.creditSales, branch, period]);

  const q = search.trim().toLowerCase();
  const matchedSales = sales.filter((x) => !q || `${x.invoiceNumber} ${x.paymentMethod} ${formatCurrency(x.totalAmount, s)}`.toLowerCase().includes(q));
  const matchedExpenses = expenses.filter((x) => !q || `${x.category} ${x.description} ${x.amount}`.toLowerCase().includes(q));
  const matchedCredits = credits.filter((x) => !q || `${x.status} ${formatCurrency(x.balance, s)}`.toLowerCase().includes(q));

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
  const collected = data.creditSales.filter((x) => (branch ? x.branchId === branch : true)).reduce((a, c) => a + (c.status === 'paid' ? c.balance + c.amountPaid : c.amountPaid), 0);
  const cap = (data.capitals.find((c) => c.branchId === branch)?.totalCapital || 0);
  const negotiated = summarizeNegotiated(sales, data.products, data.branchStocks);

  const share = async () => {
    const lines = [
      `${s.businessName} - Sales report (${myBranch?.name || 'All branches'})`,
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
      `${t('negotiated_given')}: ${formatCurrency(negotiated.given, s)} (${negotiated.lines} lines)`,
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
      <PageHeader title={t('reports')} subtitle={myBranch?.name || 'All branches'} right={
        <Button label="Share" variant="outline" icon="share-outline" onPress={share} />
      } />
      <Row style={{ marginBottom: 10 }}>
        {(['summary', 'sales', 'expenses', 'credits'] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)}
            style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 10, marginHorizontal: 2, backgroundColor: tab === t ? colors.primary : colors.card, borderWidth: 1, borderColor: tab === t ? colors.primary : colors.border }}>
            <Text style={{ color: tab === t ? '#fff' : colors.text, fontWeight: '700', textTransform: 'capitalize', fontSize: 12 }}>{t}</Text>
          </Pressable>
        ))}
      </Row>
      <FilterChips items={[
        { id: 'all' as const, label: 'All time' }, { id: 'today' as const, label: t('today') },
        { id: 'week' as const, label: t('week') }, { id: 'month' as const, label: '30 days' },
      ]} value={period} onChange={setPeriod} />
      <SearchBar value={search} onChange={setSearch} placeholder={tab === 'summary' ? 'Search report details...' : `Search ${tab}...`} />

      {tab === 'summary' ? (
        <>
          <Row>
            <Stat label="Today" value={formatCurrency(todayRevenue, s)} />
            <Stat label="This month" value={formatCurrency(monthRevenue, s)} color={colors.info} />
          </Row>
          <Row>
            <Stat label="Revenue" value={formatCurrency(revenue, s)} color={colors.primaryDark} />
            <Stat label="Expenses" value={formatCurrency(expenseTotal, s)} color={colors.danger} />
          </Row>
          <Row>
            <Stat label="Profit (est.)" value={formatCurrency(profit, s)} color={colors.warning} />
            <Stat label="Credit due" value={formatCurrency(creditOut, s)} color={colors.danger} />
          </Row>
          <Row>
            <Stat label="Credit collected" value={formatCurrency(collected, s)} color={colors.info} />
            <Stat label="Capital" value={formatCurrency(cap, s)} color={colors.primary} />
          </Row>
          <Row>
            <Stat label={t('negotiated_given')} value={formatCurrency(negotiated.given, s)} color={colors.warning} />
            <Stat label={t('negotiated_today')} value={`${negotiated.todayLines} (${formatCurrency(negotiated.todayGiven, s)})`} color={colors.primary} />
          </Row>
          <Card>
            <SectionTitle title={t('negotiated_prices')} />
            <Row><Text style={{ color: colors.sub, fontSize: 12 }}>{t('negotiated')}</Text><Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{negotiated.lines} lines / {negotiated.sales} sales</Text></Row>
            <Row><Text style={{ color: colors.sub, fontSize: 12 }}>{t('negotiated_above')}</Text><Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{formatCurrency(negotiated.extra, s)}</Text></Row>
          </Card>
        </>
      ) : null}

      {tab === 'sales' ? (
        <>
          <SectionTitle title={`Sales (${matchedSales.length})`} />
          {matchedSales.length === 0 ? <Empty text="No sales match your search" icon="receipt-outline" /> : null}
          {matchedSales.slice(0, 60).map((x) => (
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
          <SectionTitle title={`Expenses (${matchedExpenses.length})`} />
          {matchedExpenses.length === 0 ? <Empty text="No expenses match your search" icon="wallet-outline" /> : null}
          {matchedExpenses.slice(0, 60).map((x) => (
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
          <SectionTitle title={`Credits (${matchedCredits.length})`} />
          {matchedCredits.length === 0 ? <Empty text="No credit transactions match" icon="card-outline" /> : null}
          {matchedCredits.map((x) => (
            <Card key={x.id} style={{ padding: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{x.status}</Text>
                <Text style={{ fontWeight: '700', color: colors.danger }}>{formatCurrency(x.balance, s)}</Text>
              </Row>
              <Text style={{ color: colors.sub, fontSize: 12 }}>Paid {formatCurrency(x.amountPaid, s)} of {formatCurrency(x.totalAmount, s)}</Text>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
