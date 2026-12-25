import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { useNavigation, CompositeNavigationProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList, TabsParamList } from '../navigation/AppNavigator';
import { Screen, Card, StatCard, Row, SectionTitle, ListItem, Badge, Button, PageHeader, SearchBar, FilterChips, Empty } from '../ui';
import { colors } from '../theme';
import { formatCurrency } from '../lib/format';
import { useT } from '../lib/i18n';
import { summarizeNegotiated } from '../lib/negotiated';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<TabsParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const dstr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function HomeScreen() {
  const nav = useNavigation<Nav>();
  const { user, myBranch, data, refresh, refreshing, hasPerm } = useApp();
  const t = useT();
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'alerts' | 'notifications' | 'products'>('all');
  const isAdmin = user?.role === 'admin';
  const branchFilter = user?.branchId;

  const stats = useMemo(() => {
    const sales = data.sales.filter((sl) => !sl.isReturned && (isAdmin || sl.branchId === branchFilter));
    const today = dstr(new Date());
    const todaySales = sales.filter((sl) => dstr(new Date(sl.createdAt)) === today);
    const todayRevenue = todaySales.reduce((a, x) => a + x.totalAmount, 0);
    const todayProfit = todaySales.reduce((a, x) => a + x.profit, 0);
    const totalSales = sales.reduce((a, x) => a + x.totalAmount, 0);
    const totalProfit = sales.reduce((a, x) => a + x.profit, 0);

    const scopedStocks = isAdmin ? data.branchStocks : data.branchStocks.filter((bs) => bs.branchId === branchFilter);
    let stockValue = 0, lowCount = 0, outCount = 0;
    for (const row of scopedStocks) {
      const p = data.products.find((pr) => pr.id === row.productId);
      if (!p) continue;
      stockValue += row.quantity * p.sellingPrice;
      if (row.quantity === 0) outCount += 1;
      else if (row.quantity <= p.minimumStock) lowCount += 1;
    }
    const pendingTransfers = data.stockTransfers.filter((t) => t.status === 'pending').length;

    const days: { label: string; sales: number; profit: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const daySales = sales.filter((sl) => dstr(new Date(sl.createdAt)) === dstr(d));
      days.push({
        label: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3),
        sales: daySales.reduce((a, x) => a + x.totalAmount, 0),
        profit: daySales.reduce((a, x) => a + x.profit, 0),
      });
    }

    const methods: Record<string, number> = { Cash: 0, 'Mobile Money': 0, Bank: 0, Credit: 0 };
    sales.forEach((sl) => {
      const k = sl.paymentMethod === 'mobile_money' ? 'Mobile Money' : sl.paymentMethod === 'cash' ? 'Cash' : sl.paymentMethod === 'bank' ? 'Bank' : 'Credit';
      methods[k] += sl.totalAmount;
    });
    const paymentMethods = Object.entries(methods).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value }));

    const byBranch = data.branches.map((b) => {
      const bs = sales.filter((sl) => sl.branchId === b.id);
      return { name: b.name.replace(' Shop', ''), sales: bs.reduce((a, x) => a + x.totalAmount, 0), profit: bs.reduce((a, x) => a + x.profit, 0), transactions: bs.length };
    }).filter((b) => (isAdmin ? true : b.sales > 0));

    const prodQty: Record<string, number> = {};
    sales.forEach((sl) => sl.items.forEach((it) => { prodQty[it.productId] = (prodQty[it.productId] || 0) + it.quantity; }));
    const topProducts = Object.entries(prodQty).sort(([, a], [, b]) => b - a).slice(0, 5)
      .map(([id, qty]) => ({ name: data.products.find((p) => p.id === id)?.name || 'Unknown', qty }));

    const alerts = scopedStocks
      .map((row) => { const p = data.products.find((pr) => pr.id === row.productId); return { p, row }; })
      .filter((x) => x.p && x.row.quantity <= x.p.minimumStock)
      .sort((a, b) => a.row.quantity - b.row.quantity)
      .slice(0, 5)
      .map(({ p, row }) => ({ name: p!.name, branch: data.branches.find((b) => b.id === row.branchId)?.name || '', current: row.quantity, minimum: p!.minimumStock, out: row.quantity === 0 }));

    const negotiated = summarizeNegotiated(sales, data.products, data.branchStocks);

    return {
      todayRevenue, todayProfit, todayCount: todaySales.length, totalSales, totalProfit,
      stockValue, lowCount, outCount, pendingTransfers, days, paymentMethods, byBranch,
      topProducts, alerts, totalProducts: data.products.length, totalCustomers: data.customers.length,
      negotiated,
    };
  }, [data, isAdmin, branchFilter]);

  const margin = stats.todayRevenue > 0 ? ((stats.todayProfit / stats.todayRevenue) * 100).toFixed(1) : '0';
  const maxDay = Math.max(1, ...stats.days.map((d) => d.sales));
  const maxMethod = Math.max(1, ...stats.paymentMethods.map((m) => m.value));
  const q = search.trim().toLowerCase();
  const show = (id: 'alerts' | 'notifications' | 'products' | 'stats') =>
    filter === 'all' || filter === id;
  const notifs = data.notifications
    .filter((n) => !q || `${n.title} ${n.message} ${n.type}`.toLowerCase().includes(q))
    .slice(0, filter === 'notifications' ? 40 : 5);
  const topProducts = stats.topProducts.filter((p) => !q || p.name.toLowerCase().includes(q));
  const alerts = stats.alerts.filter((a) => !q || `${a.name} ${a.branch}`.toLowerCase().includes(q));

  return (
    <Screen refresh refreshing={refreshing} onRefresh={refresh}>
      <PageHeader title={t('home')} subtitle={`${s.businessName} - ${myBranch?.name || 'No branch'}`} />

      <Card style={{ padding: 14 }}>
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }} >{t('hello')} {user?.firstName || user?.username}</Text>
        <Text style={{ color: colors.sub, marginTop: 4, fontSize: 13 }}>{t('choose_what_to_do')}</Text>
        <View style={{ marginTop: 12 }}>
          <Button label={t('sell_now')} icon="cart" onPress={() => nav.navigate('POS')} />
        </View>
        <Row style={{ marginTop: 8 }}>
          <View style={{ flex: 1, marginRight: 6 }}>
            <Button label={t('add_product')} variant="outline" icon="cube-outline" onPress={() => nav.navigate('Products')} />
          </View>
          <View style={{ flex: 1, marginLeft: 6 }}>
            <Button label={t('see_sales')} variant="outline" icon="receipt-outline" onPress={() => nav.navigate('Sales')} />
          </View>
        </Row>
      </Card>

      <SearchBar value={search} onChange={setSearch} placeholder={t('search_products_alerts')} />
      <FilterChips items={[
        { id: 'all' as const, label: t('quick_view') }, { id: 'alerts' as const, label: t('stock_alerts') },
        { id: 'notifications' as const, label: t('messages') }, { id: 'products' as const, label: t('top_products') },
      ]} value={filter} onChange={setFilter} />
      {q && !alerts.length && !notifs.length && !topProducts.length ? (
        <Empty text={t('no_results')} icon="search-outline" />
      ) : null}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, color: colors.sub }}>Dashboard</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{user?.firstName || user?.username}</Text>
            <Text style={{ color: colors.primary, marginTop: 4, fontWeight: '600' }}>{myBranch?.name || 'No branch assigned'}</Text>
            <Badge label={isAdmin ? 'Admin' : 'Cashier'} color={isAdmin ? colors.info : colors.primary} soft />
          </View>
          <View>
            {s.logoUrl ? (
              <Image source={{ uri: s.logoUrl }} style={{ width: 64, height: 64, borderRadius: 14 }} resizeMode="contain" />
            ) : (
              <View style={{ width: 64, height: 64, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 24, fontWeight: '900', color: '#fff' }}>MC</Text>
              </View>
            )}
          </View>
        </Row>
      </Card>

      {!myBranch ? (
        <Card>
          <Row style={{ alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.danger }}>No branch assigned</Text>
              <Text style={{ color: colors.sub, marginTop: 2, fontSize: 13 }}>Assign a branch to your account before selling, restocking or recording expenses.</Text>
            </View>
            <Button label="Assign branch" variant="outline" onPress={() => nav.navigate('Settings')} />
          </Row>
        </Card>
      ) : null}

      {show('stats') ? (<>
      <Row>
        <StatCard label="Today's revenue" value={formatCurrency(stats.todayRevenue, s)} icon="cash-outline" color={colors.primary} onPress={() => nav.navigate('Reports')} />
        <StatCard label="Transactions today" value={String(stats.todayCount)} icon="receipt-outline" color={colors.info} onPress={() => nav.navigate('Sales')} />
      </Row>
      {isAdmin ? (
        <Row>
          <StatCard label="Today's profit" value={formatCurrency(stats.todayProfit, s)} icon="trending-up-outline" color={colors.info} onPress={() => nav.navigate('Reports')} />
          <StatCard label="Stock value" value={formatCurrency(stats.stockValue, s)} icon="pricetags-outline" color={colors.info} onPress={() => nav.navigate('Stocks')} />
        </Row>
      ) : null}
      <Row>
        <StatCard label="Products" value={String(stats.totalProducts)} icon="cube-outline" color={colors.info} onPress={() => nav.navigate('Products')} />
        <StatCard label="Customers" value={String(stats.totalCustomers)} icon="people-outline" color="#a21caf" onPress={() => nav.navigate('Customers')} />
      </Row>
      <Row>
        <StatCard label="Low stock" value={String(stats.lowCount)} icon="warning-outline" color={colors.warning} onPress={() => nav.navigate('Stocks')} />
        <StatCard label="Out of stock" value={String(stats.outCount)} icon="close-circle-outline" color={stats.outCount > 0 ? colors.danger : colors.sub} onPress={() => nav.navigate('Stocks')} />
      </Row>
      <Row>
        <StatCard label={t('negotiated_prices')} value={formatCurrency(stats.negotiated.given, s)} icon="pricetag-outline" color={colors.warning} onPress={() => nav.navigate('Reports')} />
        <StatCard label={t('negotiated_today')} value={String(stats.negotiated.todayLines)} icon="receipt-outline" color={colors.primary} onPress={() => nav.navigate('Reports')} />
      </Row>
      <Card>
        <SectionTitle title={t('negotiated_prices')} />
        <Row><Text style={{ color: colors.sub, fontSize: 12 }}>{t('negotiated_given')}</Text><Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{formatCurrency(stats.negotiated.given, s)}</Text></Row>
        <Row><Text style={{ color: colors.sub, fontSize: 12 }}>{t('negotiated_above')}</Text><Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{formatCurrency(stats.negotiated.extra, s)}</Text></Row>
        <Row><Text style={{ color: colors.sub, fontSize: 12 }}>{t('negotiated')}</Text><Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{stats.negotiated.lines} / {stats.negotiated.sales}</Text></Row>
      </Card>
      {isAdmin ? (
        <Row>
          <StatCard label="Pending transfers" value={String(stats.pendingTransfers)} icon="swap-horizontal-outline" color={colors.info} onPress={() => nav.navigate('Transfers')} />
          <StatCard label="Profit margin" value={`${margin}%`} icon="trending-up" color={colors.primary} onPress={() => nav.navigate('Reports')} />
        </Row>
      ) : null}
      <Text style={{ color: colors.muted, marginVertical: 8, textAlign: 'center', fontSize: 13 }}>
        All-time: {formatCurrency(stats.totalSales, s)} revenue · {formatCurrency(stats.totalProfit, s)} profit
      </Text>

      <SectionTitle title="Daily sales trend (7 days)" />
      <Card>
        <Row>
          {stats.days.map((d) => (
            <View key={d.label} style={{ flex: 1, alignItems: 'center' }}>
              <View style={{ height: 96, justifyContent: 'flex-end', width: 18 }}>
                <View style={{ height: Math.max(4, (d.sales / maxDay) * 92), backgroundColor: d.sales > 0 ? colors.primary : colors.border, borderRadius: 5 }} />
              </View>
              <Text style={{ fontSize: 10, color: colors.sub, marginTop: 6 }}>{d.label}</Text>
              <Text style={{ fontSize: 9, color: colors.muted, marginTop: 2 }}>{formatCurrency(d.sales, s).replace(/[^0-9KkMm.,]/g, '')}</Text>
            </View>
          ))}
        </Row>
      </Card>

      <SectionTitle title={isAdmin ? 'Branch performance' : 'Payment methods'} />
      <Card>
        {isAdmin
          ? stats.byBranch.filter((b) => b.sales > 0).map((b) => (
              <View key={b.name} style={{ marginBottom: 10 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 13, color: colors.text, fontWeight: '600' }}>{b.name}</Text>
                  <Text style={{ fontSize: 13, color: colors.sub }}>{formatCurrency(b.sales, s)} · {b.transactions} sales</Text>
                </Row>
                <View style={{ height: 6, backgroundColor: colors.border, borderRadius: 3, marginTop: 5, overflow: 'hidden' }}>
                  <View style={{ height: 6, width: `${Math.max(4, (b.sales / (stats.byBranch.reduce((m, x) => Math.max(m, x.sales), 0) || 1)) * 100)}%`, backgroundColor: colors.primary, borderRadius: 3 }} />
                </View>
              </View>
            ))
          : stats.paymentMethods.length > 0
            ? stats.paymentMethods.map((m) => (
                <View key={m.name} style={{ marginBottom: 10 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 13, color: colors.text, fontWeight: '600' }}>{m.name}</Text>
                    <Text style={{ fontSize: 13, color: colors.sub }}>{formatCurrency(m.value, s)}</Text>
                  </Row>
                  <View style={{ height: 6, backgroundColor: colors.border, borderRadius: 3, marginTop: 5, overflow: 'hidden' }}>
                    <View style={{ height: 6, width: `${(m.value / maxMethod) * 100}%`, backgroundColor: colors.primary, borderRadius: 3 }} />
                  </View>
                </View>
              ))
            : <Text style={{ color: colors.sub }}>{t('no_data')}.</Text>}
      </Card>

      </>) : null}

      {show('products') ? (<>
      <SectionTitle title="Top selling products" />
      <Card>
        {topProducts.length > 0 ? topProducts.map((p, i) => (
          <Row key={p.name} style={{ alignItems: 'center', justifyContent: 'space-between', marginVertical: 5 }}>
            <Row style={{ alignItems: 'center' }}>
              <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>{i + 1}</Text>
              </View>
              <Text style={{ fontSize: 14, color: colors.text, fontWeight: '600' }}>{p.name}</Text>
            </Row>
            <Text style={{ fontSize: 13, color: colors.sub }}>{p.qty} sold</Text>
          </Row>
        )) : <Text style={{ color: colors.sub }}>{t('no_data')}.</Text>}
      </Card>

      </>) : null}

      {show('alerts') ? (<>
      <SectionTitle title={t('stock_alerts')} />
      <Card>
        {alerts.length > 0 ? alerts.map((a) => (
          <View key={a.name} style={{
            padding: 10, borderRadius: 10, marginVertical: 4,
            backgroundColor: a.out ? colors.danger + '11' : colors.warningSoft, borderWidth: 1,
            borderColor: a.out ? colors.danger : colors.warning,
          }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: a.out ? colors.danger : colors.warning }}>{a.name}</Text>
                <Text style={{ fontSize: 11, color: colors.sub, marginTop: 1 }}>{a.branch}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: a.out ? colors.danger : colors.warning }}>{a.current} / {a.minimum}</Text>
                <Text style={{ fontSize: 10, color: colors.sub }}>{a.out ? 'Out of stock' : 'Low stock'}</Text>
              </View>
            </Row>
          </View>
        )) : (
          <Row style={{ alignItems: 'center' }}>
            <Ionicons name="checkmark-circle-outline" size={18} color={colors.primary} style={{ marginRight: 8 }} />
            <Text style={{ color: colors.sub }}>All stock levels are healthy.</Text>
          </Row>
        )}
      </Card>

      </>) : null}

      {show('notifications') ? (<>
      <SectionTitle title="Recent notifications" action={
        <Button label="View all" variant="subtle" onPress={() => nav.navigate('Notifications')} />
      } />
      {notifs.length === 0 ? (
        <Card><Text style={{ color: colors.sub }}>{t('no_data')}.</Text></Card>
      ) : (
        notifs.map((n) => (
          <ListItem
            key={n.id}
            icon={n.isRead ? 'notifications-outline' : 'notifications'}
            title={n.title}
            subtitle={n.message}
            right={<Badge label={n.isRead ? 'Read' : 'New'} color={n.isRead ? colors.sub : colors.info} soft />}
            onPress={() => nav.navigate('Notifications')}
          />
        ))
      )}

      </>) : null}

      <SectionTitle title="Quick actions" />
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Pressable style={quick} onPress={() => nav.navigate('POS')}>
            <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="cart" size={22} color={colors.primary} />
            </View>
            <Text style={{ color: colors.text, fontWeight: '600', marginTop: 6 }}>New Sale</Text>
          </Pressable>
          {hasPerm('stock') ? (
            <Pressable style={quick} onPress={() => nav.navigate('Stocks')}>
              <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="archive" size={22} color={colors.warning} />
              </View>
              <Text style={{ color: colors.text, fontWeight: '600', marginTop: 6 }}>Stock</Text>
            </Pressable>
          ) : null}
          <Pressable style={quick} onPress={() => nav.navigate('Reports')}>
            <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.info + '22', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="bar-chart" size={22} color={colors.info} />
            </View>
            <Text style={{ color: colors.text, fontWeight: '600', marginTop: 6 }}>Reports</Text>
          </Pressable>
          <Pressable style={quick} onPress={() => nav.navigate('Settings')}>
            <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: '#a21caf' + '22', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="settings" size={22} color="#a21caf" />
            </View>
            <Text style={{ color: colors.text, fontWeight: '600', marginTop: 6 }}>Settings</Text>
          </Pressable>
        </Row>
      </Card>
    </Screen>
  );
}

const quick = { alignItems: 'center' as const, padding: 8 };