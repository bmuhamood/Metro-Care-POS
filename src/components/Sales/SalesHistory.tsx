import React, { useState, useMemo } from 'react';
import { canSeeCosts } from '../../services/api';
import { Search, Eye, Printer, Trash2, X, Undo2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity, monthKey, monthLabel } from '../../data/seedData';
import { printReceipt } from '../../utils/printReceipt';
import { ViewToggle, ViewMode } from '../ui/Toolbar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { can } from '../../utils/permissions';
import { ReturnSaleModal } from './ReturnSaleModal';

export const SalesHistory: React.FC = () => {
  const { sales, branches, currentUser, products, customers, settings, getUserById, deleteSale } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [selectedSale, setSelectedSale] = useState<any>(null);
  const [view, setView] = useState<ViewMode>('list');
  const [confirmDeleteSale, setConfirmDeleteSale] = useState<any>(null);
  const [returnSaleTarget, setReturnSaleTarget] = useState<any>(null);

  const userBranchId = currentUser?.branchId;
  const isAdmin = currentUser?.role === 'admin';
  const canDeleteSale = can(currentUser, 'sales.delete');
  // Returning stock to the shelf is the same trust level as voiding a sale.
  const canReturnItems = canDeleteSale;

  const hasReturnableItems = (sale: any) =>
    !sale.isReturned && sale.items.some((it: any) => Number(it.quantity) - Number(it.returnedQty || 0) > 0.0001);

  const filteredSales = useMemo(() => {
    return sales
      .filter((sale) => {
        // Branch filter for cashiers
        if (!isAdmin && userBranchId) {
          if (sale.branchId !== userBranchId) return false;
        }

        const matchesSearch =
          sale.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesMonth = !monthFilter || monthKey(sale.createdAt) === monthFilter;
        const matchesBranch = branchFilter === 'all' || sale.branchId === branchFilter;
        const matchesPayment = paymentFilter === 'all' || sale.paymentMethod === paymentFilter;

        return matchesSearch && matchesMonth && matchesBranch && matchesPayment;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [sales, searchTerm, monthFilter, branchFilter, paymentFilter, isAdmin, userBranchId]);

  const groupedSales = useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const sale of filteredSales) {
      const key = monthKey(sale.createdAt) || 'unknown';
      groups.set(key, [...(groups.get(key) || []), sale]);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, monthSales]) => ({
        key,
        label: monthLabel(key),
        sales: monthSales,
        count: monthSales.length,
        total: monthSales.reduce((sum, sale) => sum + sale.totalAmount, 0),
        profit: monthSales.reduce((sum, sale) => sum + (sale.profit || 0), 0),
      }));
  }, [filteredSales]);

  const availableMonths = useMemo(() => {
    const keys = new Set<string>();
    sales.forEach((sale) => {
      if (!isAdmin && userBranchId && sale.branchId !== userBranchId) return;
      if (branchFilter !== 'all' && sale.branchId !== branchFilter) return;
      const key = monthKey(sale.createdAt);
      if (key) keys.add(key);
    });
    return Array.from(keys).sort().reverse();
  }, [sales, isAdmin, userBranchId, branchFilter]);

  const stats = useMemo(() => {
    const totalSales = filteredSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalProfit = filteredSales.reduce((sum, s) => sum + s.profit, 0);
    const totalTransactions = filteredSales.length;
    return { totalSales, totalProfit, totalTransactions };
  }, [filteredSales]);

  const getPaymentMethodLabel = (method: string) => {
    const labels: Record<string, string> = {
      cash: 'Cash',
      mobile_money: 'Mobile Money',
      bank: 'Bank',
      credit: 'Credit',
    };
    return labels[method] || method;
  };

  const getPaymentMethodColor = (method: string) => {
    const colors: Record<string, string> = {
      cash: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
      mobile_money: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
      bank: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
      credit: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
    };
    return colors[method] || '';
  };

  // Re-print a receipt for any past sale straight from the history
  const handlePrintReceipt = (sale: any) => {
    const branch = branches.find((b) => b.id === sale.branchId);
    const cashier = getUserById(sale.userId);
    const customer = sale.customerId
      ? customers.find((c) => c.id === sale.customerId)
      : undefined;

    printReceipt({
      format: settings.receiptFormat,
      taxId: settings.taxId,
      businessName: settings.businessName,
      businessAddress: settings.businessAddress,
      businessPhone: settings.businessPhone,
      logoUrl: settings.logoUrl,
      branchName: branch?.name,
      invoiceNumber: sale.invoiceNumber,
      dateTime: new Date(sale.createdAt).toLocaleString(),
      cashierName: cashier ? `${cashier.firstName} ${cashier.lastName}` : undefined,
      customerName: customer?.name || 'Walk-in Customer',
      customerPhone:
        customer?.phone && customer.phone !== 'N/A' ? customer.phone : undefined,
      paymentMethod: sale.paymentMethod,
      items: sale.items.map((item: any) => {
        const product = products.find((p) => p.id === item.productId);
        return {
          name: product?.name || 'Unknown item',
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          total: item.total,
          unitLabel: item.unitLabel,
          baseQuantity: item.baseQuantity,
          baseUnit: item.baseUnit,
        };
      }),
      subtotal: sale.subtotal,
      discount: sale.totalDiscount,
      vat: sale.totalVat,
      total: sale.totalAmount,
      amountPaid: sale.amountPaid,
      balance: sale.balance,
      footer: settings.receiptFooter,
      isReprint: true,
      isRefunded: !!sale.isReturned,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Sales History</h2>
          <p className="text-slate-500">{filteredSales.length} transactions</p>
        </div>
      </div>

      {/* Stats */}
      <div className={`grid grid-cols-2 ${isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-3 md:gap-4`}>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs md:text-sm text-slate-500">Total Sales</p>
          <p className="text-lg md:text-2xl font-bold text-slate-800 dark:text-white">{formatCurrency(stats.totalSales)}</p>
        </div>
        {canSeeCosts() && (
          <>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Total Profit</p>
              <p className="text-lg md:text-2xl font-bold text-emerald-600">{formatCurrency(stats.totalProfit)}</p>
            </div>
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Profit Margin</p>
              <p className="text-lg md:text-2xl font-bold text-blue-600">
                {stats.totalSales > 0 ? ((stats.totalProfit / stats.totalSales) * 100).toFixed(1) : 0}%
              </p>
            </div>
          </>
        )}
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs md:text-sm text-slate-500">Transactions</p>
          <p className="text-lg md:text-2xl font-bold text-slate-800 dark:text-white">{stats.totalTransactions}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="flex-1 min-w-0 relative">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by invoice number..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-slate-500 dark:text-slate-400" htmlFor="sales-month-filter">
              Filter by month
            </label>
            <input
              id="sales-month-filter"
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
            />
          </div>
          {isAdmin && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          )}
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
          >
            <option value="all">All Payments</option>
            <option value="cash">Cash</option>
            <option value="mobile_money">Mobile Money</option>
            <option value="bank">Bank</option>
            <option value="credit">Credit</option>
          </select>
          <ViewToggle view={view} onChange={setView} className="self-start sm:self-auto" />
        </div>
        {availableMonths.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              onClick={() => setMonthFilter('')}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                !monthFilter
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
              }`}
            >
              All months
            </button>
            {availableMonths.map((key) => (
              <button
                key={key}
                onClick={() => setMonthFilter(key)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  monthFilter === key
                    ? 'bg-emerald-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                }`}
              >
                {monthLabel(key)}
              </button>
            ))}
          </div>
        )}
      </div>

      {groupedSales.length === 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-8 text-center shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="font-medium text-slate-700 dark:text-slate-200">No sales match these filters.</p>
          <p className="text-sm text-slate-500 mt-1">Try another month, branch, or payment method.</p>
        </div>
      )}

      {/* Sales Grid */}
      {view === 'grid' && (
        <div className="space-y-6">
          {groupedSales.map((group) => (
            <section key={group.key}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h3 className="text-lg font-bold text-slate-800 dark:text-white">{group.label}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {group.count} sale{group.count === 1 ? '' : 's'} · {formatCurrency(group.total)}
                  {isAdmin && ` · Profit ${formatCurrency(group.profit)}`}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
                {group.sales.map((sale) => {
            const branch = branches.find((b) => b.id === sale.branchId);
            const cashier = getUserById(sale.userId);
            return (
              <div
                key={sale.id}
                className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-white text-sm truncate">{sale.invoiceNumber}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {new Date(sale.createdAt).toLocaleDateString()} {new Date(sale.createdAt).toLocaleTimeString()}
                    </p>
                  </div>
                  <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium shrink-0 ${getPaymentMethodColor(sale.paymentMethod)}`}>
                    {getPaymentMethodLabel(sale.paymentMethod)}
                  </span>
                </div>
                <div className="space-y-1 text-xs text-slate-500 mb-3">
                  {isAdmin && branch && <p>Branch: {branch.name}</p>}
                  {cashier && <p>Cashier: {cashier.firstName} {cashier.lastName}</p>}
                </div>
                <div className="flex items-end justify-between mt-auto pt-3 border-t border-slate-100 dark:border-slate-700">
                  <div>
                    <p className="text-xs text-slate-500">Total</p>
                    <p className="font-bold text-slate-800 dark:text-white">{formatCurrency(sale.totalAmount)}</p>
                    {isAdmin && sale.profit !== undefined && (
                      <p className="text-xs text-emerald-600">Profit: {formatCurrency(sale.profit)}</p>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setSelectedSale(sale)}
                      className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                      title="View details"
                    >
                      <Eye size={16} />
                    </button>
                    <button
                      onClick={() => handlePrintReceipt(sale)}
                      className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                      title="Print receipt"
                    >
                      <Printer size={16} />
                    </button>
                    {canReturnItems && hasReturnableItems(sale) && (
                      <button
                        onClick={() => setReturnSaleTarget(sale)}
                        className="p-1.5 text-slate-400 hover:text-orange-500 hover:bg-orange-50 dark:hover:bg-orange-900/20 rounded-lg"
                        title="Return item(s)"
                      >
                        <Undo2 size={16} />
                      </button>
                    )}
                    {canDeleteSale && (
                      <button
                        onClick={() => setConfirmDeleteSale(sale)}
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        title="Delete sale"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Sales Table */}
      {view === 'list' && (
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 dark:bg-slate-700/50">
              <tr>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Invoice</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">Date</th>
                {isAdmin && <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden md:table-cell">Branch</th>}
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden lg:table-cell">Cashier</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">Payment</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Amount</th>
                {isAdmin && <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Profit</th>}
                {isAdmin && <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase hidden md:table-cell">Margin</th>}
                <th className="px-3 md:px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">Status</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {groupedSales.map((group) => (
                <React.Fragment key={group.key}>
                  <tr className="bg-slate-100 dark:bg-slate-700/40">
                    <td colSpan={isAdmin ? 10 : 7} className="px-3 md:px-4 py-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-bold text-slate-800 dark:text-white">{group.label}</span>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {group.count} sale{group.count === 1 ? '' : 's'} · Subtotal {formatCurrency(group.total)}
                          {isAdmin && ` · Profit ${formatCurrency(group.profit)}`}
                        </span>
                      </div>
                    </td>
                  </tr>
                  {group.sales.map((sale) => {
                const cashier = getUserById(sale.userId);
                const branch = branches.find((b) => b.id === sale.branchId);
                return (
                  <tr key={sale.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-3 md:px-4 py-4 font-medium text-slate-800 dark:text-white text-sm">
                      {sale.invoiceNumber}
                    </td>
                    <td className="px-3 md:px-4 py-4 text-sm text-slate-500 hidden sm:table-cell">
                      {new Date(sale.createdAt).toLocaleDateString()}
                      <br />
                      <span className="text-xs">{new Date(sale.createdAt).toLocaleTimeString()}</span>
                    </td>
                    {isAdmin && (
                      <td className="px-3 md:px-4 py-4 text-sm text-slate-500 hidden md:table-cell">
                        {branch?.name || '-'}
                      </td>
                    )}
                    <td className="px-3 md:px-4 py-4 text-sm text-slate-500 hidden lg:table-cell">
                      {cashier?.firstName} {cashier?.lastName}
                    </td>
                    <td className="px-3 md:px-4 py-4 hidden sm:table-cell">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${getPaymentMethodColor(sale.paymentMethod)}`}>
                        {getPaymentMethodLabel(sale.paymentMethod)}
                      </span>
                    </td>
                    <td className="px-3 md:px-4 py-4 text-right font-medium text-slate-800 dark:text-white text-sm">
                      {formatCurrency(sale.totalAmount)}
                    </td>
                    {isAdmin && (
                      <td className="px-3 md:px-4 py-4 text-right text-emerald-600 text-sm">
                        {formatCurrency(sale.profit)}
                      </td>
                    )}
                    {isAdmin && (
                      <td className="px-3 md:px-4 py-4 text-right text-blue-600 text-sm hidden md:table-cell">
                        {sale.totalAmount > 0 ? ((sale.profit / sale.totalAmount) * 100).toFixed(1) : 0}%
                      </td>
                    )}
                    <td className="px-3 md:px-4 py-4 text-center">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        sale.isReturned
                          ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                          : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                      }`}>
                        {sale.isReturned ? 'Returned' : 'Completed'}
                      </span>
                    </td>
                    <td className="px-3 md:px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setSelectedSale(sale)}
                          title="View details"
                          className="p-2 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          onClick={() => handlePrintReceipt(sale)}
                          title="Print receipt"
                          className="p-2 text-slate-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"
                        >
                          <Printer size={16} />
                        </button>
                        {canReturnItems && hasReturnableItems(sale) && (
                          <button
                            onClick={() => setReturnSaleTarget(sale)}
                            title="Return item(s)"
                            className="p-2 text-slate-400 hover:text-orange-500 hover:bg-orange-50 dark:hover:bg-orange-900/20 rounded-lg"
                          >
                            <Undo2 size={16} />
                          </button>
                        )}
                        {canDeleteSale && (
                          <button
                            onClick={() => setConfirmDeleteSale(sale)}
                            title="Delete sale"
                            className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Sale Detail Modal */}
      {selectedSale && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                    {selectedSale.invoiceNumber}
                  </h3>
                  <p className="text-sm text-slate-500">
                    {new Date(selectedSale.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedSale(null)}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                >
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-6">
              <div className="space-y-2 mb-4">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Branch</span>
                  <span>{branches.find((b) => b.id === selectedSale.branchId)?.name}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Cashier</span>
                  <span>{getUserById(selectedSale.userId)?.firstName} {getUserById(selectedSale.userId)?.lastName}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Payment</span>
                  <span>{getPaymentMethodLabel(selectedSale.paymentMethod)}</span>
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-700 pt-4 mb-4">
                <h4 className="font-medium text-slate-800 dark:text-white mb-3">Items</h4>
                <div className="space-y-2">
                  {selectedSale.items.map((item: any, index: number) => {
                    const product = products.find((p) => p.id === item.productId);
                    return (
                      <div key={index} className="flex justify-between text-sm">
                        <span className="text-slate-600 dark:text-slate-400">
                          {product?.name} × {formatQuantity(item.quantity)}
                          {item.returnedQty > 0 && (
                            <span className="text-orange-500"> (returned {formatQuantity(item.returnedQty)})</span>
                          )}
                        </span>
                        <span className="font-medium">{formatCurrency(item.total)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Subtotal</span>
                  <span>{formatCurrency(selectedSale.subtotal)}</span>
                </div>
                {selectedSale.totalDiscount > 0 && (
                  <div className="flex justify-between text-sm text-red-500">
                    <span>Discount</span>
                    <span>-{formatCurrency(selectedSale.totalDiscount)}</span>
                  </div>
                )}
                {selectedSale.totalVat > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">VAT</span>
                    <span>{formatCurrency(selectedSale.totalVat)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-lg pt-2 border-t border-slate-200 dark:border-slate-700">
                  <span>Total</span>
                  <span>{formatCurrency(selectedSale.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Amount received</span>
                  <span>{formatCurrency(selectedSale.amountPaid)}</span>
                </div>
                {selectedSale.balance > 0 && (
                  <div className="flex justify-between text-sm font-semibold text-emerald-600">
                    <span>Change to give customer</span>
                    <span>{formatCurrency(selectedSale.balance)}</span>
                  </div>
                )}
                {selectedSale.balance < 0 && (
                  <div className="flex justify-between text-sm font-semibold text-orange-600">
                    <span>Balance Owed</span>
                    <span>{formatCurrency(Math.abs(selectedSale.balance))}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex gap-3 sticky bottom-0 bg-white dark:bg-slate-800">
              {canReturnItems && hasReturnableItems(selectedSale) && (
                <button
                  onClick={() => setReturnSaleTarget(selectedSale)}
                  className="px-4 py-2.5 bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/40 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
                >
                  <Undo2 size={16} />
                  Return
                </button>
              )}
              {canDeleteSale && (
                <button
                  onClick={() => setConfirmDeleteSale(selectedSale)}
                  className="px-4 py-2.5 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              )}
              <button
                onClick={() => handlePrintReceipt(selectedSale)}
                className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
              >
                <Printer size={16} />
                Print Receipt
              </button>
              <button
                onClick={() => setSelectedSale(null)}
                className="px-5 py-2.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteSale !== null}
        title="Delete this sale?"
        message={confirmDeleteSale ? `"${confirmDeleteSale.invoiceNumber}" (${formatCurrency(confirmDeleteSale.totalAmount)}) will be permanently removed from sales history along with its items. This cannot be undone.` : ''}
        confirmLabel="Delete Sale"
        onCancel={() => setConfirmDeleteSale(null)}
        onConfirm={() => {
          if (confirmDeleteSale) deleteSale(confirmDeleteSale.id);
          setConfirmDeleteSale(null);
          setSelectedSale(null);
        }}
      />

      {returnSaleTarget && (
        <ReturnSaleModal
          sale={returnSaleTarget}
          onClose={() => {
            setReturnSaleTarget(null);
            setSelectedSale(null);
          }}
        />
      )}
    </div>
  );
};
