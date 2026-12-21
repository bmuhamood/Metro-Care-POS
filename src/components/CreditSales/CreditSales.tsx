import React, { useState, useMemo } from 'react';
import { CreditCard, Check, X, DollarSign, AlertCircle, Clock } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency } from '../../data/seedData';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { FormError } from '../ui/FormError';

export const CreditSales: React.FC = () => {
  const { creditSales, branches, customers, currentUser, updateCreditSalePayment } = useStore();
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedCredit, setSelectedCredit] = useState<any>(null);
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<ViewMode>('list');
  const [error, setError] = useState('');

  const isAdmin = currentUser?.role === 'admin';

  const filteredCreditSales = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return creditSales.filter((cs) => {
      if (!isAdmin && currentUser?.branchId) {
        if (cs.branchId !== currentUser.branchId) return false;
      }
      if (term) {
        const customer = customers.find((c) => c.id === cs.customerId);
        const branch = branches.find((b) => b.id === cs.branchId);
        const haystack = `${customer?.name || ''} ${branch?.name || ''}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [creditSales, isAdmin, currentUser, searchTerm, customers, branches]);

  const stats = useMemo(() => {
    const totalCredit = filteredCreditSales.reduce((sum, cs) => sum + cs.totalAmount, 0);
    const totalPaid = filteredCreditSales.reduce((sum, cs) => sum + cs.amountPaid, 0);
    const totalBalance = filteredCreditSales.reduce((sum, cs) => sum + cs.balance, 0);
    const pendingCount = filteredCreditSales.filter((cs) => cs.status === 'pending').length;
    const partialCount = filteredCreditSales.filter((cs) => cs.status === 'partial').length;
    const paidCount = filteredCreditSales.filter((cs) => cs.status === 'paid').length;

    return { totalCredit, totalPaid, totalBalance, pendingCount, partialCount, paidCount };
  }, [filteredCreditSales]);

  const openPaymentModal = (credit: any) => {
    setError('');
    setSelectedCredit(credit);
    setPaymentAmount(0);
    setShowPaymentModal(true);
  };

  const handlePayment = () => {
    setError('');

    if (!selectedCredit) return;
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setError('Payment amount must be greater than zero.');
      return;
    }
    const remaining = selectedCredit.balance ?? 0;
    if (paymentAmount > remaining) {
      setError(`Payment cannot exceed the outstanding balance of ${formatCurrency(remaining)}.`);
      return;
    }

    updateCreditSalePayment(selectedCredit.id, paymentAmount);
    setShowPaymentModal(false);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
            <Check size={12} /> Paid
          </span>
        );
      case 'partial':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400">
            <Clock size={12} /> Partial
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
            <AlertCircle size={12} /> Pending
          </span>
        );
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white">Credit Sales</h2>
          <p className="text-slate-500 text-sm">{creditSales.length} total records ({filteredCreditSales.length} shown)</p>
        </div>
      </div>

      {/* Search + View Toggle */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by customer or branch..."
          />
          <ViewToggle view={view} onChange={setView} className="self-start sm:self-auto" />
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2 mb-2">
            <CreditCard size={16} className="text-blue-500" />
            <p className="text-xs text-slate-500">Total Credit</p>
          </div>
          <p className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">{formatCurrency(stats.totalCredit)}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2 mb-2">
            <DollarSign size={16} className="text-green-500" />
            <p className="text-xs text-slate-500">Total Collected</p>
          </div>
          <p className="text-lg md:text-xl font-bold text-green-600">{formatCurrency(stats.totalPaid)}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle size={16} className="text-red-500" />
            <p className="text-xs text-slate-500">Outstanding</p>
          </div>
          <p className="text-lg md:text-xl font-bold text-red-600">{formatCurrency(stats.totalBalance)}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs text-slate-500 mb-2">Status Summary</p>
          <div className="flex gap-2 text-xs">
            <span className="text-red-600">{stats.pendingCount} Pending</span>
            <span className="text-yellow-600">{stats.partialCount} Partial</span>
            <span className="text-green-600">{stats.paidCount} Paid</span>
          </div>
        </div>
      </div>

      {view === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          {filteredCreditSales.map((credit) => {
            const customer = customers.find((c) => c.id === credit.customerId);
            const branch = branches.find((b) => b.id === credit.branchId);
            return (
              <div
                key={credit.id}
                className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 dark:text-white truncate">
                      {customer?.name || 'Unknown'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {branch?.name?.replace(' Shop', '') || '-'} · {new Date(credit.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  {getStatusBadge(credit.status)}
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm mb-3">
                  <div>
                    <p className="text-xs text-slate-500">Total</p>
                    <p className="font-medium text-slate-800 dark:text-white">{formatCurrency(credit.totalAmount)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Paid</p>
                    <p className="font-medium text-green-600">{formatCurrency(credit.amountPaid)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Balance</p>
                    <p className="font-medium text-red-600">{formatCurrency(credit.balance)}</p>
                  </div>
                </div>
                {credit.status !== 'paid' && (
                  <button
                    onClick={() => openPaymentModal(credit)}
                    className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-medium"
                  >
                    <DollarSign size={14} />
                    Record Payment
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Credit Sales Table */}
      {view === 'list' && (
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-700/50">
              <tr>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Customer</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Branch</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Date</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Total</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Paid</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Balance</th>
                <th className="px-3 md:px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">Status</th>
                <th className="px-3 md:px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {filteredCreditSales.map((credit) => {
                const customer = customers.find((c) => c.id === credit.customerId);
                const branch = branches.find((b) => b.id === credit.branchId);
                return (
                  <tr key={credit.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-3 md:px-4 py-3 font-medium text-slate-800 dark:text-white">
                      {customer?.name || 'Unknown'}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400">
                      {branch?.name?.replace(' Shop', '') || '-'}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400">
                      {new Date(credit.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-right text-slate-800 dark:text-white font-medium">
                      {formatCurrency(credit.totalAmount)}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-right text-green-600">
                      {formatCurrency(credit.amountPaid)}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-right text-red-600 font-medium">
                      {formatCurrency(credit.balance)}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-center">
                      {getStatusBadge(credit.status)}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-center">
                      {credit.status !== 'paid' && (
                        <button
                          onClick={() => openPaymentModal(credit)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-medium"
                        >
                          <DollarSign size={14} />
                          Pay
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Payment Modal */}
      {showPaymentModal && selectedCredit && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Record Payment
                </h3>
                <button onClick={() => setShowPaymentModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-4">
                <p className="text-sm text-slate-500">Outstanding Balance</p>
                <p className="text-2xl font-bold text-red-600">{formatCurrency(selectedCredit.balance)}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payment Amount (UGX)
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedCredit.balance}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(Number(e.target.value))}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-2xl font-bold text-center"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[5000, 10000, 20000].map((amount) => (
                  <button
                    key={amount}
                    onClick={() => setPaymentAmount(Math.min(amount, selectedCredit.balance))}
                    className="py-2 text-sm bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-lg"
                  >
                    {(amount / 1000).toFixed(0)}K
                  </button>
                ))}
              </div>
              <button
                onClick={() => setPaymentAmount(selectedCredit.balance)}
                className="w-full py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-lg text-sm font-medium"
              >
                Pay Full Amount
              </button>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowPaymentModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button
                  onClick={handlePayment}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2"
                >
                  <Check size={18} />
                  Record Payment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
