import React, { useMemo } from 'react';
import { canSeeCosts } from '../../services/api';
import {
  TrendingUp,
  Package,
  Users,
  AlertTriangle,
  DollarSign,
  ArrowLeftRight,
  ShoppingCartIcon,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { summarizeNegotiated } from '../../utils/negotiated';

const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444'];

export const Dashboard: React.FC<{ onNavigate?: (page: string) => void }> = ({ onNavigate }) => {
  const {
    currentUser,
    sales,
    products,
    customers,
    branchStocks,
    branches,
    stockTransfers,
    notifications,
  } = useStore();

  const isAdmin = currentUser?.role === 'admin';
  const userBranchId = currentUser?.branchId;

  // Filter sales based on user role
  const filteredSales = useMemo(() => {
    if (isAdmin) return sales.filter((s) => !s.isReturned);
    return sales.filter((s) => s.branchId === userBranchId && !s.isReturned);
  }, [sales, isAdmin, userBranchId]);

  // Local-date helper (avoids UTC drift — Uganda is UTC+3)
  const toLocalDateKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ============================================
  // ALL SUMMARIES BELOW ARE COMPUTED FROM SALES HISTORY
  // ============================================
  const stats = useMemo(() => {
    const now = new Date();
    const todayKey = toLocalDateKey(now);

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yesterday);

    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 6);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const saleKey = (s: { createdAt: string }) => toLocalDateKey(new Date(s.createdAt));

    const todaySales = filteredSales.filter((s) => saleKey(s) === todayKey);
    const yesterdaySales = filteredSales.filter((s) => saleKey(s) === yesterdayKey);
    const weekSales = filteredSales.filter((s) => new Date(s.createdAt) >= weekAgo && saleKey(s) <= todayKey);
    const monthSales = filteredSales.filter((s) => new Date(s.createdAt) >= monthStart);

    const sum = (arr: typeof filteredSales, field: 'totalAmount' | 'profit') =>
      arr.reduce((acc, s) => acc + s[field], 0);

    const todayRevenue = sum(todaySales, 'totalAmount');
    const todayProfit = sum(todaySales, 'profit');
    const todayTransactions = todaySales.length;

    const yesterdayRevenue = sum(yesterdaySales, 'totalAmount');
    const weekRevenue = sum(weekSales, 'totalAmount');
    const monthRevenue = sum(monthSales, 'totalAmount');

    // Real day-over-day change from sales history (no hard-coded %)
    const dayChange =
      yesterdayRevenue > 0
        ? ((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 100
        : todayRevenue > 0
        ? 100
        : 0;

    // Cash collected today vs credit taken today (from history)
    const cashCollectedToday = todaySales.reduce((acc, s) => acc + s.amountPaid, 0);
    const creditToday = todaySales
      .filter((s) => s.paymentMethod === 'credit')
      .reduce((acc, s) => acc + (s.totalAmount - s.amountPaid), 0);

    // Stock calculations
    const relevantStocks = isAdmin
      ? branchStocks
      : branchStocks.filter((bs) => bs.branchId === userBranchId);

    const lowStockCount = relevantStocks.filter((bs) => {
      const product = products.find((p) => p.id === bs.productId);
      return product && bs.quantity > 0 && bs.quantity <= product.minimumStock;
    }).length;

    const outOfStockCount = relevantStocks.filter((bs) => bs.quantity === 0).length;

    const totalStockValue = relevantStocks.reduce((sumv, bs) => {
      const product = products.find((p) => p.id === bs.productId);
      return sumv + (product ? bs.quantity * (bs.sellingPrice ?? product.sellingPrice) : 0);
    }, 0);

    const pendingTransfers = stockTransfers.filter((t) => t.status === 'pending').length;

    // All-time totals from sales history
    const totalSales = sum(filteredSales, 'totalAmount');
    const totalProfit = sum(filteredSales, 'profit');

    return {
      todayRevenue,
      todayProfit,
      todayTransactions,
      yesterdayRevenue,
      weekRevenue,
      monthRevenue,
      dayChange,
      cashCollectedToday,
      creditToday,
      totalProducts: products.length,
      totalCustomers: customers.length,
      totalStockValue,
      lowStockCount,
      outOfStockCount,
      pendingTransfers,
      totalSales,
      totalProfit,
    };
  }, [filteredSales, products, customers, branchStocks, stockTransfers, isAdmin, userBranchId]);

  // Most recent sales straight from sales history
  const recentSales = useMemo(
    () =>
      [...filteredSales]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 6),
    [filteredSales]
  );

  // Chart data - Daily sales for last 7 days with profit margin (local dates)
  const dailySalesData = useMemo(() => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = toLocalDateKey(date);
      const daySales = filteredSales.filter(
        (s) => toLocalDateKey(new Date(s.createdAt)) === dateStr
      );
      const totalSales = daySales.reduce((sum, s) => sum + s.totalAmount, 0);
      const totalProfit = daySales.reduce((sum, s) => sum + s.profit, 0);
      const profitMargin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
      days.push({
        date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        fullDate: dateStr,
        sales: totalSales,
        profit: totalProfit,
        margin: profitMargin.toFixed(1),
        transactions: daySales.length,
      });
    }
    return days;
  }, [filteredSales]);

  // Branch comparison data (admin only)
  const branchComparisonData = useMemo(() => {
    if (!isAdmin) return [];
    return branches.map((branch) => {
      const branchSales = sales.filter(
        (s) => s.branchId === branch.id && !s.isReturned
      );
      return {
        name: branch.name.replace(' Shop', ''),
        sales: branchSales.reduce((sum, s) => sum + s.totalAmount, 0),
        profit: branchSales.reduce((sum, s) => sum + s.profit, 0),
        transactions: branchSales.length,
      };
    });
  }, [branches, sales, isAdmin]);

  // Payment method breakdown
  const paymentMethodData = useMemo(() => {
    const methods: Record<string, number> = {
      Cash: 0,
      'Mobile Money': 0,
      Bank: 0,
      Credit: 0,
    };
    filteredSales.forEach((s) => {
      switch (s.paymentMethod) {
        case 'cash':
          methods['Cash'] += s.totalAmount;
          break;
        case 'mobile_money':
          methods['Mobile Money'] += s.totalAmount;
          break;
        case 'bank':
          methods['Bank'] += s.totalAmount;
          break;
        case 'credit':
          methods['Credit'] += s.totalAmount;
          break;
      }
    });
    return Object.entries(methods)
      .filter(([, value]) => value > 0)
      .map(([name, value]) => ({ name, value }));
  }, [filteredSales]);

  // Top selling products
  const topProducts = useMemo(() => {
    const productSales: Record<string, number> = {};
    filteredSales.forEach((sale) => {
      sale.items.forEach((item) => {
        productSales[item.productId] =
          (productSales[item.productId] || 0) + item.quantity;
      });
    });
    return Object.entries(productSales)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([productId, quantity]) => {
        const product = products.find((p) => p.id === productId);
        return {
          name: product?.name || 'Unknown',
          quantity,
        };
      });
  }, [filteredSales, products]);

  // Low stock alerts
  const lowStockAlerts = useMemo(() => {
    const relevantStocks = isAdmin
      ? branchStocks
      : branchStocks.filter((bs) => bs.branchId === userBranchId);

    return relevantStocks
      .filter((bs) => {
        const product = products.find((p) => p.id === bs.productId);
        return product && bs.quantity <= product.minimumStock;
      })
      .map((bs) => {
        const product = products.find((p) => p.id === bs.productId);
        const branch = branches.find((b) => b.id === bs.branchId);
        return {
          product: product?.name || 'Unknown',
          branch: branch?.name || 'Unknown',
          current: bs.quantity,
          minimum: product?.minimumStock || 0,
          isOut: bs.quantity === 0,
        };
      })
      .sort((a, b) => a.current - b.current)
      .slice(0, 5);
  }, [branchStocks, products, branches, isAdmin, userBranchId]);

  const negotiated = useMemo(
    () => summarizeNegotiated(filteredSales, products, branchStocks),
    [filteredSales, products, branchStocks],
  );

  const statCards = useMemo(() => {
    const profitMargin = stats.todayRevenue > 0
      ? ((stats.todayProfit / stats.todayRevenue) * 100).toFixed(1)
      : '0';

    const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const changeLabel = `${stats.dayChange >= 0 ? '+' : ''}${stats.dayChange.toFixed(0)}% vs yesterday (${formatCurrency(stats.yesterdayRevenue)})`;

    const cards: Array<{
      title: string;
      value: string;
      icon: React.ReactNode;
      color: string;
      subtitle?: string;
      onClick?: () => void;
    }> = [
      {
        title: `Today — ${today}`,
        value: formatCurrency(stats.todayRevenue),
        icon: <DollarSign size={24} />,
        color: 'bg-emerald-500',
        subtitle: `${stats.todayTransactions} transactions · from sales history`,
        onClick: onNavigate ? () => onNavigate('today-sales') : undefined,
      },
    ];

    // Revenue analytics (Last 7 Days / This Month) are restricted to administrators
    if (isAdmin) {
      cards.push({
        title: 'Last 7 Days',
        value: formatCurrency(stats.weekRevenue),
        icon: <TrendingUp size={24} />,
        color: 'bg-indigo-500',
        subtitle: changeLabel,
      });
      cards.push({
        title: 'This Month',
        value: formatCurrency(stats.monthRevenue),
        icon: <TrendingUp size={24} />,
        color: 'bg-cyan-600',
        subtitle: 'From sales history',
      });
    }

    // Profit is only shown to people allowed to see costs
    if (canSeeCosts()) {
      cards.push({
        title: "Today's Profit & Margin",
        value: formatCurrency(stats.todayProfit),
        icon: <TrendingUp size={24} />,
        color: 'bg-blue-500',
        subtitle: `Margin: ${profitMargin}% · All-time profit: ${formatCurrency(stats.totalProfit)}`,
      });
      cards.push({
        title: 'Cash Collected Today',
        value: formatCurrency(stats.cashCollectedToday),
        icon: <DollarSign size={24} />,
        color: 'bg-green-600',
        subtitle: stats.creditToday > 0 ? `Credit outstanding today: ${formatCurrency(stats.creditToday)}` : 'No credit sales today',
      });
    }

    cards.push(
      {
        title: 'Total Products',
        value: stats.totalProducts.toString(),
        icon: <Package size={24} />,
        color: 'bg-purple-500',
      },
      {
        title: 'Total Customers',
        value: stats.totalCustomers.toString(),
        icon: <Users size={24} />,
        color: 'bg-orange-500',
      }
    );

    // Show Stock Value only to admins
    if (isAdmin) {
      cards.push({
        title: 'Stock Value',
        value: formatCurrency(stats.totalStockValue),
        icon: <ShoppingCartIcon size={24} />,
        color: 'bg-cyan-500',
      });
    }

    cards.push(
      {
        title: 'Low Stock Alerts',
        value: stats.lowStockCount.toString(),
        icon: <AlertTriangle size={24} />,
        color: stats.lowStockCount > 0 ? 'bg-yellow-500' : 'bg-slate-500',
      },
      {
        title: 'Out of Stock',
        value: stats.outOfStockCount.toString(),
        icon: <AlertTriangle size={24} />,
        color: stats.outOfStockCount > 0 ? 'bg-red-500' : 'bg-slate-500',
      }
    );

    cards.push({
      title: 'Negotiated Prices',
      value: formatCurrency(negotiated.given),
      icon: <DollarSign size={24} />,
      color: 'bg-amber-500',
      subtitle: `${negotiated.lines} negotiated line${negotiated.lines === 1 ? '' : 's'} today: ${negotiated.todayLines} • given off catalog`,
    });

    if (isAdmin) {
      cards.push({
        title: 'Pending Transfers',
        value: stats.pendingTransfers.toString(),
        icon: <ArrowLeftRight size={24} />,
        color: 'bg-indigo-500',
      });
    }

    return cards;
  }, [stats, isAdmin, onNavigate, negotiated]);

  return (
    <div className="space-y-6">
      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat, index) => (
          <div
            key={index}
            role={stat.onClick ? 'button' : undefined}
            tabIndex={stat.onClick ? 0 : undefined}
            onClick={stat.onClick}
            onKeyDown={stat.onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stat.onClick!(); } } : undefined}
            title={stat.onClick ? 'View today\'s sales' : undefined}
            className={`bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700 ${
              stat.onClick ? 'cursor-pointer hover:border-emerald-500 hover:shadow-md transition-all group' : ''
            }`}
          >
            <div className="flex items-start justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-1 truncate">
                  {stat.title}
                </p>
                <p className="text-xl font-bold text-slate-800 dark:text-white truncate">
                  {stat.value}
                </p>
                {stat.subtitle && (
                  <p className={`text-xs font-medium mt-1 ${stat.onClick ? 'text-emerald-600 dark:text-emerald-400 group-hover:underline' : 'text-emerald-600 dark:text-emerald-400'}`}>{stat.subtitle}</p>
                )}
                {stat.onClick && (
                  <p className="text-[11px] text-slate-400 mt-1 opacity-0 group-hover:opacity-100 transition-opacity">Tap to view today's sales</p>
                )}
              </div>
              <div className={`${stat.color} p-2.5 rounded-lg text-white flex-shrink-0`}>
                {stat.icon}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sales Chart */}
        <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">
            Daily Sales Trend
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySalesData}>
                <defs>
                  <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="profitGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 12, fill: '#64748b' }}
                />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1e293b',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#10b981"
                  fill="url(#salesGradient)"
                  name="Sales"
                />
                <Area
                  type="monotone"
                  dataKey="profit"
                  stroke="#3b82f6"
                  fill="url(#profitGradient)"
                  name="Profit"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Branch Comparison or Payment Methods */}
        {isAdmin ? (
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">
              Branch Performance
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={branchComparisonData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1e293b',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#fff',
                    }}
                  />
                  <Bar dataKey="sales" fill="#10b981" name="Sales" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" fill="#3b82f6" name="Profit" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">
              Payment Methods
            </h3>
            <div className="h-64 flex items-center justify-center">
              {paymentMethodData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentMethodData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {paymentMethodData.map((_, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={COLORS[index % COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#1e293b',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#fff',
                      }}
                      formatter={(value) => formatCurrency(Number(value))}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-slate-500">No sales data</p>
              )}
            </div>
            <div className="flex justify-center gap-4 mt-4">
              {paymentMethodData.map((entry, index) => (
                <div key={entry.name} className="flex items-center gap-2">
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: COLORS[index % COLORS.length] }}
                  />
                  <span className="text-sm text-slate-600 dark:text-slate-400">
                    {entry.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Recent Sales — straight from sales history */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white">
            Recent Sales History
          </h3>
          <span className="text-xs text-slate-400">
            {filteredSales.length} total transaction{filteredSales.length !== 1 ? 's' : ''}
          </span>
        </div>
        {recentSales.length === 0 ? (
          <p className="text-center text-slate-500 py-6 text-sm">
            No sales recorded yet. Sales made in the POS or via Quick Sale buttons appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {recentSales.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 dark:text-white truncate">
                    {s.invoiceNumber}
                    {isAdmin && (
                      <span className="ml-2 text-xs font-normal text-slate-400">
                        {branches.find((b) => b.id === s.branchId)?.name?.replace(' Shop', '')}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    {new Date(s.createdAt).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {' · '}
                    <span className="capitalize">{s.paymentMethod.replace('_', ' ')}</span>
                    {s.amountPaid < s.totalAmount && (
                      <span className="text-orange-500"> · owes {formatCurrency(s.totalAmount - s.amountPaid)}</span>
                    )}
                  </p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-bold text-slate-800 dark:text-white">
                    {formatCurrency(s.totalAmount)}
                  </p>
                  {isAdmin && (
                    <p className="text-xs text-emerald-600">+{formatCurrency(s.profit)}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Top Selling Products */}
        <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">
            Top Selling Products
          </h3>
          <div className="space-y-3">
            {topProducts.length > 0 ? (
              topProducts.map((item, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center text-sm font-medium">
                      {index + 1}
                    </span>
                    <span className="text-sm font-medium text-slate-800 dark:text-white">
                      {item.name}
                    </span>
                  </div>
                  <span className="text-sm text-slate-500">
                    {formatQuantity(item.quantity)} sold
                  </span>
                </div>
              ))
            ) : (
              <p className="text-slate-500 text-center py-4">No sales data</p>
            )}
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">
            Stock Alerts
          </h3>
          <div className="space-y-3">
            {lowStockAlerts.length > 0 ? (
              lowStockAlerts.map((alert, index) => (
                <div
                  key={index}
                  className={`p-3 rounded-lg ${
                    alert.isOut
                      ? 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'
                      : 'bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p
                        className={`text-sm font-medium ${
                          alert.isOut
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-yellow-700 dark:text-yellow-400'
                        }`}
                      >
                        {alert.product}
                      </p>
                      <p className="text-xs text-slate-500">{alert.branch}</p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`text-sm font-bold ${
                          alert.isOut
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-yellow-600 dark:text-yellow-400'
                        }`}
                      >
                        {alert.current} / {alert.minimum}
                      </p>
                      <p className="text-xs text-slate-500">
                        {alert.isOut ? 'Out of stock' : 'Low stock'}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-slate-500 text-center py-4">
                All stock levels are healthy
              </p>
            )}
          </div>
        </div>

        {/* Recent Notifications */}
        <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">
            Recent Notifications
          </h3>
          <div className="space-y-3">
            {notifications.slice(0, 5).map((notif) => (
              <div
                key={notif.id}
                className={`p-3 rounded-lg border ${
                  notif.isRead
                    ? 'bg-slate-50 dark:bg-slate-700/30 border-slate-200 dark:border-slate-700'
                    : 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800'
                }`}
              >
                <p
                  className={`text-sm font-medium ${
                    notif.isRead
                      ? 'text-slate-600 dark:text-slate-400'
                      : 'text-blue-700 dark:text-blue-400'
                  }`}
                >
                  {notif.title}
                </p>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                  {notif.message}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Negotiated Prices */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white">
            Negotiated Prices
          </h3>
          <span className="text-xs text-slate-500">{negotiated.sales} sales • {negotiated.lines} lines</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 p-3">
            <p className="text-xs text-amber-700 dark:text-amber-300">Given off catalog (all time)</p>
            <p className="text-lg font-bold text-amber-800 dark:text-amber-200">{formatCurrency(negotiated.given)}</p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-700/50 p-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">Today's negotiated lines</p>
            <p className="text-lg font-bold text-slate-800 dark:text-white">{negotiated.todayLines} ({formatCurrency(negotiated.todayGiven)} off)</p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-700/50 p-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">Charged above catalog</p>
            <p className="text-lg font-bold text-slate-800 dark:text-white">{formatCurrency(negotiated.extra)}</p>
          </div>
        </div>
        {negotiated.recent.length > 0 ? (
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {negotiated.recent.slice(0, 10).map((x, i) => (
              <div key={`${x.saleId}-${i}`} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-700/40 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 dark:text-white truncate">{x.productName}</p>
                  <p className="text-slate-500">{x.invoiceNumber} • {formatQuantity(x.qty)} × {formatCurrency(x.catalogPrice)} → {formatCurrency(x.soldPrice)}</p>
                </div>
                <span className={`font-semibold flex-shrink-0 ml-2 ${x.diff >= 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {x.diff >= 0 ? '-' : '+'}{formatCurrency(Math.abs(x.diff))}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500 text-center py-3">No negotiated prices recorded yet.</p>
        )}
      </div>
    </div>
  );
};
