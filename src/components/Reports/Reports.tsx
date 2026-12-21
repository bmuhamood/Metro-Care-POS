import React, { useState, useMemo, useEffect, useRef } from 'react';
import { canSeeCosts } from '../../services/api';
import { FileSpreadsheet, FileText, Download, RefreshCw } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { reportError } from '../../utils/errorBus';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { exportToExcel, exportToPDF, formatCurrencyExport, ReportData } from '../../utils/exportReports';

export const Reports: React.FC = () => {
  const { sales, creditSales, products, branchStocks, branches, expenses, customers, settings, getUserById } = useStore();
  const [reportType, setReportType] = useState('sales');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [branchFilter, setBranchFilter] = useState('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const lastCreditSalesCount = useRef(creditSales.length);

  // Force refresh when report type changes to 'credit'
  useEffect(() => {
    if (reportType === 'credit') {
      setRefreshKey(prev => prev + 1);
    }
  }, [reportType]);

  // Also refresh when creditSales count changes while viewing credit report
  useEffect(() => {
    if (reportType === 'credit' && creditSales.length !== lastCreditSalesCount.current) {
      lastCreditSalesCount.current = creditSales.length;
      setRefreshKey(prev => prev + 1);
    }
  }, [reportType, creditSales.length]);

  const refreshData = async () => {
    try {
      await useStore.getState().syncNow();
    } catch (e) {
      reportError(e, 'Data refresh');
    }
  };

  // Credit sales data for reports - always computed fresh from creditSales array
  const filteredCreditSales = creditSales.filter((cs) => {
    const csDate = cs.createdAt.split('T')[0];
    const matchesDate =
      (!dateRange.start || csDate >= dateRange.start) &&
      (!dateRange.end || csDate <= dateRange.end);
    const matchesBranch = branchFilter === 'all' || cs.branchId === branchFilter;
    return matchesDate && matchesBranch;
  });

  const creditStats = {
    totalCredit: filteredCreditSales.reduce((sum, cs) => sum + cs.totalAmount, 0),
    totalPaid: filteredCreditSales.reduce((sum, cs) => sum + cs.amountPaid, 0),
    totalOutstanding: filteredCreditSales.reduce((sum, cs) => sum + cs.balance, 0),
    pendingCount: filteredCreditSales.filter((cs) => cs.status === 'pending').length,
    partialCount: filteredCreditSales.filter((cs) => cs.status === 'partial').length,
    paidCount: filteredCreditSales.filter((cs) => cs.status === 'paid').length,
  };

  const filteredSales = useMemo(() => {
    return sales.filter((sale) => {
      const saleDate = sale.createdAt.split('T')[0];
      const matchesDate =
        (!dateRange.start || saleDate >= dateRange.start) &&
        (!dateRange.end || saleDate <= dateRange.end);
      const matchesBranch = branchFilter === 'all' || sale.branchId === branchFilter;
      return matchesDate && matchesBranch && !sale.isReturned;
    });
  }, [sales, dateRange, branchFilter]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((expense) => {
      const matchesDate =
        (!dateRange.start || expense.date >= dateRange.start) &&
        (!dateRange.end || expense.date <= dateRange.end);
      const matchesBranch = branchFilter === 'all' || expense.branchId === branchFilter;
      return matchesDate && matchesBranch;
    });
  }, [expenses, dateRange, branchFilter]);

  const totalExpenseAmount = useMemo(() => {
    return filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
  }, [filteredExpenses]);

  const expensesByCategory = useMemo(() => {
    const byCategory: Record<string, number> = {};
    filteredExpenses.forEach((e) => {
      byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
    });
    return Object.entries(byCategory).sort(([, a], [, b]) => b - a);
  }, [filteredExpenses]);

  const salesStats = useMemo(() => {
    const totalRevenue = filteredSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalProfit = filteredSales.reduce((sum, s) => sum + s.profit, 0);
    const totalTransactions = filteredSales.length;
    const totalDiscount = filteredSales.reduce((sum, s) => sum + s.totalDiscount, 0);
    const totalVat = filteredSales.reduce((sum, s) => sum + s.totalVat, 0);

    // Payment breakdown - shows actual cash collected vs outstanding credit
    const cashSales = filteredSales.filter((s) => s.paymentMethod === 'cash');
    const mobileMoneySales = filteredSales.filter((s) => s.paymentMethod === 'mobile_money');
    const bankSales = filteredSales.filter((s) => s.paymentMethod === 'bank');
    const creditSalesInData = filteredSales.filter((s) => s.paymentMethod === 'credit');

    // Cash collected (full amount for non-credit, partial for credit sales)
    const cashCollected = cashSales.reduce((sum, s) => sum + s.amountPaid, 0)
      + mobileMoneySales.reduce((sum, s) => sum + s.amountPaid, 0)
      + bankSales.reduce((sum, s) => sum + s.amountPaid, 0);

    // Credit outstanding balance
    const creditOutstanding = creditSalesInData.reduce((sum, s) => sum + (s.totalAmount - s.amountPaid), 0);

    // Total actually collected
    const totalCollected = cashCollected + creditSalesInData.reduce((sum, s) => sum + s.amountPaid, 0);

    const paymentBreakdown = {
      cash: cashSales.reduce((sum, s) => sum + s.amountPaid, 0),
      mobile_money: mobileMoneySales.reduce((sum, s) => sum + s.amountPaid, 0),
      bank: bankSales.reduce((sum, s) => sum + s.amountPaid, 0),
      credit_paid: creditSalesInData.reduce((sum, s) => sum + s.amountPaid, 0),
      credit_outstanding: creditOutstanding,
    };

    return { totalRevenue, totalProfit, totalTransactions, totalDiscount, totalVat, paymentBreakdown, totalCollected, cashCollected, creditOutstanding };
  }, [filteredSales]);

  const stockStats = useMemo(() => {
    const relevantStocks = branchFilter === 'all' 
      ? branchStocks 
      : branchStocks.filter((s) => s.branchId === branchFilter);

    const totalStockValue = relevantStocks.reduce((sum, bs) => {
      const product = products.find((p) => p.id === bs.productId);
      return sum + (product ? bs.quantity * (bs.sellingPrice ?? product.sellingPrice) : 0);
    }, 0);

    const lowStockItems = relevantStocks.filter((bs) => {
      const product = products.find((p) => p.id === bs.productId);
      return product && bs.quantity > 0 && bs.quantity <= product.minimumStock;
    }).length;

    const outOfStockItems = relevantStocks.filter((bs) => bs.quantity === 0).length;

    return { totalStockValue, lowStockItems, outOfStockItems };
  }, [branchStocks, products, branchFilter]);

  const topProducts = useMemo(() => {
    const productSales: Record<string, { quantity: number; revenue: number }> = {};
    filteredSales.forEach((sale) => {
      sale.items.forEach((item) => {
        if (!productSales[item.productId]) {
          productSales[item.productId] = { quantity: 0, revenue: 0 };
        }
        productSales[item.productId].quantity += item.quantity;
        productSales[item.productId].revenue += item.total;
      });
    });

    return Object.entries(productSales)
      .map(([productId, data]) => {
        const product = products.find((p) => p.id === productId);
        return { product: product?.name || 'Unknown', ...data };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [filteredSales, products]);

  const branchPerformance = useMemo(() => {
    return branches.map((branch) => {
      const branchSales = filteredSales.filter((s) => s.branchId === branch.id);
      return {
        branch: branch.name,
        sales: branchSales.reduce((sum, s) => sum + s.totalAmount, 0),
        profit: branchSales.reduce((sum, s) => sum + s.profit, 0),
        transactions: branchSales.length,
      };
    });
  }, [filteredSales, branches]);

  // ============================================
  // BUILD REPORT DATA FOR EXPORT
  // ============================================
  const buildReportData = (): ReportData => {
    const branchName = branchFilter === 'all' 
      ? 'All Branches' 
      : branches.find((b) => b.id === branchFilter)?.name || 'Unknown';
    
    const dateRangeStr = dateRange.start && dateRange.end 
      ? `${dateRange.start} to ${dateRange.end}`
      : dateRange.start 
        ? `From ${dateRange.start}`
        : dateRange.end 
          ? `Until ${dateRange.end}`
          : 'All Time';

    switch (reportType) {
      case 'sales':
        return {
          title: 'Sales Report',
          dateRange: dateRangeStr,
          branch: branchName,
          columns: [
            { header: 'Invoice', key: 'invoiceNumber' },
            { header: 'Date', key: 'date' },
            { header: 'Branch', key: 'branchName' },
            { header: 'Cashier', key: 'cashier' },
            { header: 'Customer', key: 'customer' },
            { header: 'Payment Method', key: 'paymentMethod' },
            { header: 'Subtotal (UGX)', key: 'subtotal', format: formatCurrencyExport },
            { header: 'Discount (UGX)', key: 'discount', format: formatCurrencyExport },
            { header: 'VAT (UGX)', key: 'vat', format: formatCurrencyExport },
            { header: 'Total (UGX)', key: 'total', format: formatCurrencyExport },
            { header: 'Profit (UGX)', key: 'profit', format: formatCurrencyExport },
          ],
          rows: filteredSales.map((sale) => {
            const branch = branches.find((b) => b.id === sale.branchId);
            const cashier = getUserById(sale.userId);
            return {
              invoiceNumber: sale.invoiceNumber,
              date: new Date(sale.createdAt).toLocaleString(),
              branchName: branch?.name || '-',
              cashier: cashier ? `${cashier.firstName} ${cashier.lastName}` : '-',
              customer: 'Walk-in',
              paymentMethod: sale.paymentMethod.replace('_', ' ').toUpperCase(),
              subtotal: sale.subtotal,
              discount: sale.totalDiscount,
              vat: sale.totalVat,
              total: sale.totalAmount,
              profit: sale.profit,
            };
          }),
          summary: [
            { label: 'Total Sales', value: `UGX ${formatCurrencyExport(salesStats.totalRevenue)}` },
            { label: 'Total Collected', value: `UGX ${formatCurrencyExport(salesStats.totalCollected || 0)}` },
            { label: '  - Cash', value: `UGX ${formatCurrencyExport(salesStats.paymentBreakdown.cash)}` },
            { label: '  - Mobile Money', value: `UGX ${formatCurrencyExport(salesStats.paymentBreakdown.mobile_money)}` },
            { label: '  - Bank', value: `UGX ${formatCurrencyExport(salesStats.paymentBreakdown.bank)}` },
            { label: '  - Credit (Paid)', value: `UGX ${formatCurrencyExport(salesStats.paymentBreakdown.credit_paid)}` },
            { label: 'Credit Outstanding', value: `UGX ${formatCurrencyExport(salesStats.creditOutstanding || 0)}` },
            { label: 'Total Profit', value: `UGX ${formatCurrencyExport(salesStats.totalProfit)}` },
            { label: 'Total VAT', value: `UGX ${formatCurrencyExport(salesStats.totalVat)}` },
            { label: 'Total Discount', value: `UGX ${formatCurrencyExport(salesStats.totalDiscount)}` },
            { label: 'Transactions', value: salesStats.totalTransactions.toString() },
            { label: 'Profit Margin', value: salesStats.totalRevenue > 0 ? `${((salesStats.totalProfit / salesStats.totalRevenue) * 100).toFixed(1)}%` : '0%' },
          ],
        };

      case 'stock':
        return {
          title: 'Stock Report',
          branch: branchName,
          columns: [
            { header: 'Product', key: 'product' },
            { header: 'SKU', key: 'sku' },
            { header: 'Branch', key: 'branch' },
            { header: 'Quantity', key: 'quantity' },
            { header: 'Min Stock', key: 'minStock' },
            { header: 'Unit Price (UGX)', key: 'unitPrice', format: formatCurrencyExport },
            { header: 'Stock Value (UGX)', key: 'stockValue', format: formatCurrencyExport },
            { header: 'Status', key: 'status' },
          ],
          rows: branchStocks
            .filter((bs) => branchFilter === 'all' || bs.branchId === branchFilter)
            .map((bs) => {
              const product = products.find((p) => p.id === bs.productId);
              const branch = branches.find((b) => b.id === bs.branchId);
              const status = bs.quantity === 0 ? 'OUT OF STOCK' 
                : bs.quantity <= (product?.minimumStock || 0) ? 'LOW STOCK' 
                : 'IN STOCK';
              return {
                product: product?.name || 'Unknown',
                sku: product?.sku || '-',
                branch: branch?.name || '-',
                quantity: bs.quantity,
                minStock: product?.minimumStock || 0,
                unitPrice: product ? (bs.sellingPrice ?? product.sellingPrice) : 0,
                stockValue: bs.quantity * (product ? (bs.sellingPrice ?? product.sellingPrice) : 0),
                status,
              };
            }),
          summary: [
            { label: 'Total Stock Value', value: `UGX ${formatCurrencyExport(stockStats.totalStockValue)}` },
            { label: 'Low Stock Items', value: stockStats.lowStockItems.toString() },
            { label: 'Out of Stock Items', value: stockStats.outOfStockItems.toString() },
          ],
        };

      case 'profit':
        return {
          title: 'Profit Report',
          dateRange: dateRangeStr,
          branch: branchName,
          columns: [
            { header: 'Branch', key: 'branch' },
            { header: 'Sales (UGX)', key: 'sales', format: formatCurrencyExport },
            { header: 'Profit (UGX)', key: 'profit', format: formatCurrencyExport },
            { header: 'Transactions', key: 'transactions' },
            { header: 'Margin %', key: 'margin' },
          ],
          rows: branchPerformance.map((bp) => ({
            branch: bp.branch,
            sales: bp.sales,
            profit: bp.profit,
            transactions: bp.transactions,
            margin: bp.sales > 0 ? `${((bp.profit / bp.sales) * 100).toFixed(1)}%` : '0%',
          })),
          summary: [
            { label: 'Gross Profit (from Sales)', value: `UGX ${formatCurrencyExport(salesStats.totalProfit)}` },
            { label: 'Total Expenses', value: `UGX ${formatCurrencyExport(totalExpenseAmount)}` },
            { label: 'NET PROFIT', value: `UGX ${formatCurrencyExport(salesStats.totalProfit - totalExpenseAmount)}` },
            { label: 'Profit Margin', value: salesStats.totalRevenue > 0 ? `${((salesStats.totalProfit / salesStats.totalRevenue) * 100).toFixed(1)}%` : '0%' },
          ],
        };

      case 'products':
        return {
          title: 'Top Products Report',
          dateRange: dateRangeStr,
          branch: branchName,
          columns: [
            { header: 'Rank', key: 'rank' },
            { header: 'Product', key: 'product' },
            { header: 'Quantity Sold', key: 'quantity' },
            { header: 'Revenue (UGX)', key: 'revenue', format: formatCurrencyExport },
          ],
          rows: topProducts.map((item, idx) => ({
            rank: idx + 1,
            product: item.product,
            quantity: item.quantity,
            revenue: item.revenue,
          })),
        };

      case 'expenses':
        return {
          title: 'Expenses Report',
          dateRange: dateRangeStr,
          branch: branchName,
          columns: [
            { header: 'Date', key: 'date' },
            { header: 'Branch', key: 'branch' },
            { header: 'Category', key: 'category' },
            { header: 'Description', key: 'description' },
            { header: 'Amount (UGX)', key: 'amount', format: formatCurrencyExport },
          ],
          rows: filteredExpenses.map((expense) => {
            const branch = branches.find((b) => b.id === expense.branchId);
            return {
              date: new Date(expense.date).toLocaleDateString(),
              branch: branch?.name || '-',
              category: expense.category,
              description: expense.description,
              amount: expense.amount,
            };
          }),
          summary: [
            { label: 'Total Expenses', value: `UGX ${formatCurrencyExport(totalExpenseAmount)}` },
            { label: 'Number of Records', value: filteredExpenses.length.toString() },
            { label: 'Categories', value: expensesByCategory.length.toString() },
            ...expensesByCategory.map(([cat, amt]) => ({
              label: cat,
              value: `UGX ${formatCurrencyExport(amt)}`,
            })),
          ],
        };

      case 'credit':
        return {
          title: 'Credit Sales Report',
          dateRange: dateRangeStr,
          branch: branchName,
          columns: [
            { header: 'Customer', key: 'customer' },
            { header: 'Branch', key: 'branch' },
            { header: 'Date', key: 'date' },
            { header: 'Status', key: 'status' },
            { header: 'Total Amount (UGX)', key: 'totalAmount', format: formatCurrencyExport },
            { header: 'Amount Paid (UGX)', key: 'amountPaid', format: formatCurrencyExport },
            { header: 'Outstanding (UGX)', key: 'balance', format: formatCurrencyExport },
          ],
          rows: filteredCreditSales.map((cs) => {
            const customer = customers.find((c) => c.id === cs.customerId);
            const branch = branches.find((b) => b.id === cs.branchId);
            return {
              customer: customer?.name || 'Unknown',
              branch: branch?.name || '-',
              date: new Date(cs.createdAt).toLocaleString(),
              status: cs.status.toUpperCase(),
              totalAmount: cs.totalAmount,
              amountPaid: cs.amountPaid,
              balance: cs.balance,
            };
          }),
          summary: [
            { label: 'Total Credit Sales', value: `UGX ${formatCurrencyExport(creditStats.totalCredit)}` },
            { label: 'Total Collected', value: `UGX ${formatCurrencyExport(creditStats.totalPaid)}` },
            { label: 'Total Outstanding', value: `UGX ${formatCurrencyExport(creditStats.totalOutstanding)}` },
            { label: 'Pending (Unpaid)', value: creditStats.pendingCount.toString() },
            { label: 'Partial Payments', value: creditStats.partialCount.toString() },
            { label: 'Fully Paid', value: creditStats.paidCount.toString() },
          ],
        };

      default:
        return {
          title: 'Report',
          columns: [],
          rows: [],
        };
    }
  };

  const handleExportExcel = () => {
    const data = buildReportData();
    exportToExcel({
      ...data,
      businessName: settings.businessName,
      businessAddress: settings.businessAddress,
      businessPhone: settings.businessPhone,
      logoUrl: settings.logoUrl,
    });
  };

  const handleExportPDF = () => {
    const data = buildReportData();
    exportToPDF({
      ...data,
      businessName: settings.businessName,
      businessAddress: settings.businessAddress,
      businessPhone: settings.businessPhone,
      logoUrl: settings.logoUrl,
    });
  };

  return (
    <div className="space-y-6">
      {/* Quick data status indicator */}
      <div className="bg-slate-50 dark:bg-slate-800 rounded-lg p-2 px-3 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-4 items-center">
        <span>Data: <strong>{sales.length}</strong> sales</span>
        <span><strong>{creditSales.length}</strong> credit sales</span>
        <span><strong>{expenses.length}</strong> expenses</span>
        <span><strong>{customers.length}</strong> customers</span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Reports</h2>
          <p className="text-slate-500">View business analytics and reports</p>
        </div>
        {/* Refresh & Download Buttons */}
        <div className="flex gap-2">
          <button
            onClick={refreshData}
            className="flex items-center gap-2 px-3 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg transition-colors text-sm"
            title="Refresh data"
          >
            <RefreshCw size={18} /> Refresh
          </button>
          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors shadow-sm"
            title="Download as Excel (CSV)"
          >
            <FileSpreadsheet size={18} />
            <span className="hidden sm:inline">Excel</span>
          </button>
          <button
            onClick={handleExportPDF}
            className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors shadow-sm"
            title="Download as PDF"
          >
            <FileText size={18} />
            <span className="hidden sm:inline">PDF</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-4 flex-wrap">
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
          >
            <option value="sales">Sales Report</option>
            <option value="stock">Stock Report</option>
            {canSeeCosts() && <option value="profit">Profit Report</option>}
            <option value="products">Product Report</option>
            <option value="expenses">Expenses Report</option>
            <option value="credit">Credit Sales Report</option>
          </select>
          <input
            type="date"
            value={dateRange.start}
            onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
            placeholder="Start Date"
          />
          <input
            type="date"
            value={dateRange.end}
            onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
            placeholder="End Date"
          />
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
          >
            <option value="all">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>

        {/* Quick Download Info Bar */}
        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Download size={14} />
            <span>Click Excel or PDF above to download the current report</span>
          </div>
          <div className="text-xs text-slate-400">
            Report: <span className="font-medium text-slate-600 dark:text-slate-300">{reportType.toUpperCase()}</span>
            {dateRange.start && dateRange.end && (
              <span className="ml-2">• {dateRange.start} to {dateRange.end}</span>
            )}
          </div>
        </div>
      </div>

      {/* Sales Report */}
      {reportType === 'sales' && (
        <div className="space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Total Revenue</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">{formatCurrency(salesStats.totalRevenue)}</p>
            </div>
            {canSeeCosts() && (
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Total Profit</p>
              <p className="text-2xl font-bold text-emerald-600">{formatCurrency(salesStats.totalProfit)}</p>
            </div>
            )}
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Transactions</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">{salesStats.totalTransactions}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Total VAT</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">{formatCurrency(salesStats.totalVat)}</p>
            </div>
          </div>

          {/* Payment Breakdown */}
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Payment Method Breakdown</h3>

            {/* Cash Collected Section */}
            <p className="text-xs font-medium text-slate-500 mb-2 uppercase tracking-wide">Cash Collected</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
              <div className="p-3 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg border border-emerald-200 dark:border-emerald-800">
                <p className="text-xs text-emerald-600 font-medium">Cash</p>
                <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">{formatCurrency(salesStats.paymentBreakdown.cash)}</p>
              </div>
              <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800">
                <p className="text-xs text-blue-600 font-medium">Mobile Money</p>
                <p className="text-lg font-bold text-blue-700 dark:text-blue-400">{formatCurrency(salesStats.paymentBreakdown.mobile_money)}</p>
              </div>
              <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg border border-purple-200 dark:border-purple-800">
                <p className="text-xs text-purple-600 font-medium">Bank</p>
                <p className="text-lg font-bold text-purple-700 dark:text-purple-400">{formatCurrency(salesStats.paymentBreakdown.bank)}</p>
              </div>
              <div className="p-3 bg-cyan-50 dark:bg-cyan-900/20 rounded-lg border border-cyan-200 dark:border-cyan-800">
                <p className="text-xs text-cyan-600 font-medium">Credit (Paid)</p>
                <p className="text-lg font-bold text-cyan-700 dark:text-cyan-400">{formatCurrency(salesStats.paymentBreakdown.credit_paid)}</p>
              </div>
            </div>

            {/* Total Collected Summary */}
            <div className="p-3 bg-green-50 dark:bg-green-900/20 rounded-lg border-2 border-green-300 dark:border-green-700 mb-5">
              <div className="flex justify-between items-center">
                <span className="text-sm font-semibold text-green-700 dark:text-green-400">TOTAL COLLECTED</span>
                <span className="text-xl font-bold text-green-800 dark:text-green-300">{formatCurrency(salesStats.totalCollected || 0)}</span>
              </div>
            </div>

            {/* Credit Outstanding Section */}
            <p className="text-xs font-medium text-slate-500 mb-2 uppercase tracking-wide">Outstanding Credit (Not Yet Collected)</p>
            <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg border-2 border-red-300 dark:border-red-700">
              <div className="flex justify-between items-center">
                <span className="text-sm font-semibold text-red-700 dark:text-red-400">CREDIT OUTSTANDING</span>
                <span className="text-xl font-bold text-red-800 dark:text-red-300">{formatCurrency(salesStats.creditOutstanding || 0)}</span>
              </div>
            </div>
          </div>

          {/* Branch Performance */}
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Branch Performance</h3>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="text-left py-3 text-sm font-medium text-slate-500">Branch</th>
                    <th className="text-right py-3 text-sm font-medium text-slate-500">Sales</th>
                    {canSeeCosts() && <th className="text-right py-3 text-sm font-medium text-slate-500">Profit</th>}
                    <th className="text-right py-3 text-sm font-medium text-slate-500">Transactions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {branchPerformance.map((bp) => (
                    <tr key={bp.branch}>
                      <td className="py-3 text-slate-800 dark:text-white font-medium">{bp.branch}</td>
                      <td className="py-3 text-right">{formatCurrency(bp.sales)}</td>
                      {canSeeCosts() && <td className="py-3 text-right text-emerald-600">{formatCurrency(bp.profit)}</td>}
                      <td className="py-3 text-right">{bp.transactions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Stock Report */}
      {reportType === 'stock' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Total Stock Value</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">{formatCurrency(stockStats.totalStockValue)}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Low Stock Items</p>
              <p className="text-2xl font-bold text-yellow-600">{stockStats.lowStockItems}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Out of Stock Items</p>
              <p className="text-2xl font-bold text-red-600">{stockStats.outOfStockItems}</p>
            </div>
          </div>
        </div>
      )}

      {/* Products Report */}
      {reportType === 'products' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
          <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Top Selling Products</h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="text-left py-3 text-sm font-medium text-slate-500">#</th>
                  <th className="text-left py-3 text-sm font-medium text-slate-500">Product</th>
                  <th className="text-right py-3 text-sm font-medium text-slate-500">Quantity Sold</th>
                  <th className="text-right py-3 text-sm font-medium text-slate-500">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {topProducts.map((item, index) => (
                  <tr key={index}>
                    <td className="py-3 text-slate-500">{index + 1}</td>
                    <td className="py-3 text-slate-800 dark:text-white font-medium">{item.product}</td>
                    <td className="py-3 text-right">{formatQuantity(item.quantity)}</td>
                    <td className="py-3 text-right">{formatCurrency(item.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Profit Report */}
      {reportType === 'profit' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Profit Summary</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className="p-4 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg">
                <p className="text-sm text-emerald-600">Gross Profit (from Sales)</p>
                <p className="text-2xl font-bold text-emerald-600">{formatCurrency(salesStats.totalProfit)}</p>
              </div>
              <div className="p-4 bg-red-50 dark:bg-red-900/20 rounded-lg">
                <p className="text-sm text-red-600">Total Expenses</p>
                <p className="text-2xl font-bold text-red-600">{formatCurrency(totalExpenseAmount)}</p>
              </div>
              <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                <p className="text-sm text-blue-600">Net Profit</p>
                <p className="text-2xl font-bold text-blue-600">{formatCurrency(salesStats.totalProfit - totalExpenseAmount)}</p>
              </div>
            </div>
            <div className="mt-4 p-4 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
              <p className="text-sm text-slate-500">Profit Margin</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">
                {salesStats.totalRevenue > 0 
                  ? ((salesStats.totalProfit / salesStats.totalRevenue) * 100).toFixed(1)
                  : 0}%
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Expenses Report */}
      {reportType === 'expenses' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Total Expenses</p>
              <p className="text-2xl font-bold text-red-600">{formatCurrency(totalExpenseAmount)}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Number of Records</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">{filteredExpenses.length}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-sm text-slate-500">Categories</p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white">{expensesByCategory.length}</p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Expenses by Category</h3>
            <div className="space-y-2">
              {expensesByCategory.map(([category, amount]) => (
                <div key={category} className="flex justify-between items-center p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                  <span className="font-medium text-slate-800 dark:text-white">{category}</span>
                  <span className="font-bold text-red-600">{formatCurrency(amount)}</span>
                </div>
              ))}
              {expensesByCategory.length === 0 && (
                <p className="text-center text-slate-500 py-4">No expenses recorded for this period</p>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Expense Records</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="text-left py-2 text-slate-500">Date</th>
                    <th className="text-left py-2 text-slate-500">Branch</th>
                    <th className="text-left py-2 text-slate-500">Category</th>
                    <th className="text-left py-2 text-slate-500">Description</th>
                    <th className="text-right py-2 text-slate-500">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {filteredExpenses.map((expense) => {
                    const branch = branches.find((b) => b.id === expense.branchId);
                    return (
                      <tr key={expense.id}>
                        <td className="py-2 text-slate-600 dark:text-slate-400">{new Date(expense.date).toLocaleDateString()}</td>
                        <td className="py-2 text-slate-600 dark:text-slate-400">{branch?.name?.replace(' Shop', '')}</td>
                        <td className="py-2 text-slate-600 dark:text-slate-400">{expense.category}</td>
                        <td className="py-2 text-slate-600 dark:text-slate-400">{expense.description}</td>
                        <td className="py-2 text-right font-medium text-red-600">{formatCurrency(expense.amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Credit Sales Report */}
      {reportType === 'credit' && (
        <div className="space-y-6" key={`credit-report-${refreshKey}-${creditSales.length}`}>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Total Credit Sales</p>
              <p className="text-xl md:text-2xl font-bold text-orange-600">{formatCurrency(creditStats.totalCredit)}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Total Collected</p>
              <p className="text-xl md:text-2xl font-bold text-green-600">{formatCurrency(creditStats.totalPaid)}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Outstanding Balance</p>
              <p className="text-xl md:text-2xl font-bold text-red-600">{formatCurrency(creditStats.totalOutstanding)}</p>
            </div>
          </div>

          {/* Status Breakdown */}
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Status Breakdown</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="p-4 bg-red-50 dark:bg-red-900/20 rounded-lg text-center">
                <p className="text-sm text-red-600">Pending (Unpaid)</p>
                <p className="text-2xl font-bold text-red-700">{creditStats.pendingCount}</p>
              </div>
              <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg text-center">
                <p className="text-sm text-yellow-600">Partial Payments</p>
                <p className="text-2xl font-bold text-yellow-700">{creditStats.partialCount}</p>
              </div>
              <div className="p-4 bg-green-50 dark:bg-green-900/20 rounded-lg text-center">
                <p className="text-sm text-green-600">Fully Paid</p>
                <p className="text-2xl font-bold text-green-700">{creditStats.paidCount}</p>
              </div>
            </div>
          </div>

          {/* Credit Sales Records */}
          <div className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white mb-4">Credit Sales Records</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="text-left py-2 text-slate-500">Customer</th>
                    <th className="text-left py-2 text-slate-500 hidden sm:table-cell">Branch</th>
                    <th className="text-left py-2 text-slate-500 hidden md:table-cell">Date</th>
                    <th className="text-right py-2 text-slate-500">Total</th>
                    <th className="text-right py-2 text-slate-500">Paid</th>
                    <th className="text-right py-2 text-slate-500">Balance</th>
                    <th className="text-center py-2 text-slate-500">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {filteredCreditSales.map((cs) => {
                    const customer = customers.find((c) => c.id === cs.customerId);
                    const branch = branches.find((b) => b.id === cs.branchId);
                    const statusColor = cs.status === 'paid' 
                      ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                      : cs.status === 'partial'
                        ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                        : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
                    return (
                      <tr key={cs.id}>
                        <td className="py-2 text-slate-800 dark:text-white font-medium">
                          {customer?.name || 'Unknown'}
                        </td>
                        <td className="py-2 text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                          {branch?.name?.replace(' Shop', '') || '-'}
                        </td>
                        <td className="py-2 text-slate-600 dark:text-slate-400 hidden md:table-cell">
                          {new Date(cs.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-2 text-right text-slate-800 dark:text-white">
                          {formatCurrency(cs.totalAmount)}
                        </td>
                        <td className="py-2 text-right text-green-600">
                          {formatCurrency(cs.amountPaid)}
                        </td>
                        <td className="py-2 text-right font-medium text-red-600">
                          {formatCurrency(cs.balance)}
                        </td>
                        <td className="py-2 text-center">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium capitalize ${statusColor}`}>
                            {cs.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredCreditSales.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No credit sales found for this period
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
