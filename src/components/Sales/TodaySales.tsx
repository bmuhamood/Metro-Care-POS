import React, { useMemo, useState } from 'react';
import { canSeeCosts } from '../../services/api';
import { ArrowLeft, Eye, Printer, X, Receipt } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { printReceipt } from '../../utils/printReceipt';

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

export const TodaySales: React.FC<{ onNavigate?: (page: string) => void }> = ({ onNavigate }) => {
  const { sales, branches, currentUser, products, customers, settings, getUserById } = useStore();
  const [branchFilter, setBranchFilter] = useState('all');
  const [selectedSale, setSelectedSale] = useState<any>(null);

  const isAdmin = currentUser?.role === 'admin';
  const userBranchId = currentUser?.branchId;
  const todayKey = new Date().toDateString();

  const todaySales = useMemo(() => {
    return sales
      .filter((s) => new Date(s.createdAt).toDateString() === todayKey)
      .filter((s) => isAdmin || s.branchId === userBranchId)
      .filter((s) => branchFilter === 'all' || s.branchId === branchFilter)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [sales, todayKey, isAdmin, userBranchId, branchFilter]);

  const stats = useMemo(() => {
    const totalRevenue = todaySales.reduce((sum, s) => sum + s.totalAmount, 0);
    const cashCollected = todaySales.reduce((sum, s) => sum + s.amountPaid, 0);
    const creditOutstanding = todaySales
      .filter((s) => s.balance < 0)
      .reduce((sum, s) => sum + Math.abs(s.balance), 0);
    const profit = todaySales.reduce((sum, s) => sum + (s.profit || 0), 0);
    return { totalRevenue, cashCollected, creditOutstanding, profit, count: todaySales.length };
  }, [todaySales]);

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
      customerPhone: customer?.phone && customer.phone !== 'N/A' ? customer.phone : undefined,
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
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Today's Sales</h2>
          <p className="text-slate-500">
            {stats.count} transaction{stats.count === 1 ? '' : 's'} ·{' '}
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
        {onNavigate && (
          <button
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-2 px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium transition-colors self-start sm:self-auto"
          >
            <ArrowLeft size={16} />
            Back to Dashboard
          </button>
        )}
      </div>

      {/* Summary */}
      <div className={`grid grid-cols-2 ${isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-3 md:gap-4`}>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs md:text-sm text-slate-500">Total Sales Today</p>
          <p className="text-lg md:text-2xl font-bold text-slate-800 dark:text-white">{formatCurrency(stats.totalRevenue)}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs md:text-sm text-slate-500">Cash Collected</p>
          <p className="text-lg md:text-2xl font-bold text-emerald-600">{formatCurrency(stats.cashCollected)}</p>
        </div>
        {isAdmin && (
          <>
            {canSeeCosts() && (
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Profit Today</p>
              <p className="text-lg md:text-2xl font-bold text-blue-600">{formatCurrency(stats.profit)}</p>
            </div>
            )}
            <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
              <p className="text-xs md:text-sm text-slate-500">Credit Outstanding</p>
              <p className="text-lg md:text-2xl font-bold text-orange-600">{formatCurrency(stats.creditOutstanding)}</p>
            </div>
          </>
        )}
      </div>

      {/* Branch filter for admins */}
      {isAdmin && (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Branch:</span>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm font-medium"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Sale Cards */}
      {todaySales.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-8 shadow-sm border border-slate-200 dark:border-slate-700 text-center">
          <Receipt size={48} className="mx-auto text-slate-300 mb-4" />
          <p className="text-slate-500">No sales recorded today yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          {todaySales.map((sale) => {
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
                      {new Date(sale.createdAt).toLocaleTimeString()}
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
                    {sale.balance < 0 && (
                      <p className="text-xs text-orange-600">Owed: {formatCurrency(Math.abs(sale.balance))}</p>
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
                      className="p-1.5 text-slate-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"
                      title="Print receipt"
                    >
                      <Printer size={16} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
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
                  <span>{branches.find((b) => b.id === selectedSale.branchId)?.name || '-'}</span>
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
                          {product?.name || 'Unknown'} × {formatQuantity(item.quantity)}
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
                  <span className="text-slate-500">Paid</span>
                  <span>{formatCurrency(selectedSale.amountPaid)}</span>
                </div>
                {selectedSale.balance > 0 && (
                  <div className="flex justify-between text-sm text-emerald-600">
                    <span>Change</span>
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

            <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex gap-3 sticky bottom-0 bg-white dark:bg-slate-800">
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
    </div>
  );
};